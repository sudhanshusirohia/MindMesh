from __future__ import annotations

import asyncio
import json
import uuid
from contextlib import asynccontextmanager
from typing import AsyncGenerator

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sse_starlette.sse import EventSourceResponse

from backend.agents.claude import ClaudeAgent
from backend.agents.chatgpt import ChatGPTAgent
from backend.agents.gemini import GeminiAgent
from backend.debate.orchestrator import DebateOrchestrator
from backend.debate.synthesizer import Synthesizer
from backend.models import AgentName, AgentResponse, ChatSession, DebateRequest, DebateResult, DebateStatus, RoundResult, SSEEvent
from backend.storage import (
    init_db, save_debate, update_debate, list_debates, get_debate,
    create_session, list_sessions, get_session, update_session_timestamp,
    update_session_title, list_debates_in_session, delete_session,
)

# Active in-memory debates (cleared once complete + TTL passed)
_debates: dict[str, DebateResult] = {}
# SSE queues per debate
_streams: dict[str, asyncio.Queue] = {}
# Cancellable tasks per debate
_tasks: dict[str, asyncio.Task] = {}

_SENTINEL = object()
_MEM_TTL_SECONDS = 300  # remove completed debates from memory after 5 min


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(title="MindMesh", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _build_session_context(session_id: str | None, current_debate_id: str) -> str:
    """Return a compact summary of all previously completed debates in the session."""
    if not session_id:
        return ""
    try:
        history = list_debates_in_session(session_id)
    except Exception:
        return ""

    lines: list[str] = []
    for item in history:
        if item["debate_id"] == current_debate_id:
            continue  # skip the debate currently being run
        if item["status"] != DebateStatus.complete.value:
            continue  # only include fully completed debates
        debate = get_debate(item["debate_id"])
        if debate is None or debate.final_report is None:
            continue
        report = debate.final_report
        lines.append(f'[Previous debate — Topic: "{report.topic}"]')
        lines.append(f'Recommendation: {report.recommendation}')
        if report.agreements:
            lines.append(f'Agreements: {"; ".join(report.agreements)}')
        if report.disagreements:
            lines.append(f'Disagreements: {"; ".join(report.disagreements)}')
        for summary in report.agent_summaries:
            kp = "; ".join(summary.key_points[:2])  # top 2 key points per agent
            lines.append(f'  {summary.agent.value.upper()} stance: {summary.stance} — {kp}')
        lines.append("")

    if not lines:
        return ""
    return (
        "=== Conversation history (previous debates in this session) ===\n\n"
        + "\n".join(lines).rstrip()
        + "\n\n=== End of conversation history ===\n"
        + "Use this context to understand the ongoing conversation and build on prior conclusions."
    )


def _make_agents(
    agents: list[str] | None = None,
    model_overrides: dict[str, str] | None = None,
):
    overrides = model_overrides or {}
    factories = {
        "claude":  lambda: ClaudeAgent(model=overrides.get("claude")),
        "chatgpt": lambda: ChatGPTAgent(model=overrides.get("chatgpt")),
        "gemini":  lambda: GeminiAgent(model=overrides.get("gemini")),
    }
    keys = [k for k in (agents or factories.keys()) if k in factories]
    return [factories[k]() for k in keys] or [f() for f in factories.values()]


async def _cleanup_after(debate_id: str, delay: float) -> None:
    await asyncio.sleep(delay)
    _debates.pop(debate_id, None)
    _streams.pop(debate_id, None)
    _tasks.pop(debate_id, None)


async def _run_debate(
    debate_id: str,
    topic: str,
    rounds: int,
    agents: list[str] | None = None,
    model_overrides: dict[str, str] | None = None,
    session_id: str | None = None,
) -> None:
    queue = _streams[debate_id]
    debate = _debates[debate_id]
    debate.status = DebateStatus.running

    try:
        agent_instances = _make_agents(agents, model_overrides)
        orchestrator = DebateOrchestrator(agent_instances)
        synthesizer = Synthesizer()
        session_context = _build_session_context(session_id, debate_id)

        # Track rounds directly from agent_response events — no double serialization
        current_round_responses: dict[int, list[AgentResponse]] = {}

        async for event in orchestrator.run(topic, rounds, session_context):
            await queue.put(event)

            if event.type == "agent_response":
                r = event.data["round"]
                current_round_responses.setdefault(r, []).append(
                    AgentResponse(
                        agent=AgentName(event.data["agent"]),
                        round=r,
                        content=event.data["content"],
                        error=event.data.get("error", False),
                    )
                )
            elif event.type == "round_end":
                r = event.data["round"]
                rr = RoundResult(round=r, responses=current_round_responses.get(r, []))
                debate.rounds.append(rr)
                update_debate(debate)

        await queue.put(SSEEvent(type="synthesis_start", data={}))

        # Pick best available model for synthesis (prefer claude, fall back through successful agents)
        successful_agents = {
            resp.agent
            for rr in debate.rounds
            for resp in rr.responses
            if not resp.error
        }
        final_report = await synthesizer.synthesize(topic, debate.rounds, successful_agents, queue, session_context)
        debate.final_report = final_report
        debate.status = DebateStatus.complete
        update_debate(debate)

        await queue.put(SSEEvent(type="final_report", data=final_report.model_dump()))
    except asyncio.CancelledError:
        debate.status = DebateStatus.cancelled
        update_debate(debate)
        await queue.put(SSEEvent(type="error", data={"message": "Debate cancelled"}))
    except Exception as exc:
        debate.status = DebateStatus.error
        update_debate(debate)
        await queue.put(SSEEvent(type="error", data={"message": str(exc)}))
    finally:
        await queue.put(_SENTINEL)
        asyncio.create_task(_cleanup_after(debate_id, _MEM_TTL_SECONDS))


@app.post("/sessions", status_code=201)
async def create_session_endpoint(body: dict) -> dict:
    title = str(body.get("title", "New Chat"))[:50]
    session = create_session(title)
    return {"session_id": session.session_id, "title": session.title}


@app.patch("/sessions/{session_id}", status_code=200)
async def rename_session_endpoint(session_id: str, body: dict) -> dict:
    if get_session(session_id) is None:
        raise HTTPException(status_code=404, detail="Session not found")
    title = str(body.get("title", "")).strip()
    if not title:
        raise HTTPException(status_code=422, detail="title is required")
    update_session_title(session_id, title)
    return {"session_id": session_id, "title": title[:50]}


@app.get("/sessions")
async def list_sessions_endpoint() -> list[dict]:
    return list_sessions()


@app.delete("/sessions/{session_id}", status_code=200)
async def delete_session_endpoint(session_id: str) -> dict:
    if get_session(session_id) is None:
        raise HTTPException(status_code=404, detail="Session not found")
    delete_session(session_id)
    return {"session_id": session_id, "deleted": True}


@app.get("/sessions/{session_id}/debates")
async def list_session_debates(session_id: str) -> list[dict]:
    if get_session(session_id) is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return list_debates_in_session(session_id)


@app.post("/debate", status_code=202)
async def start_debate(request: DebateRequest) -> dict:
    debate_id = str(uuid.uuid4())
    _debates[debate_id] = DebateResult(
        debate_id=debate_id,
        topic=request.topic,
        status=DebateStatus.pending,
    )
    save_debate(_debates[debate_id], session_id=request.session_id)
    if request.session_id:
        update_session_timestamp(request.session_id)
    _streams[debate_id] = asyncio.Queue()

    task = asyncio.create_task(_run_debate(debate_id, request.topic, request.rounds, request.agents, request.model_overrides, request.session_id))
    _tasks[debate_id] = task

    return {"debate_id": debate_id}


@app.delete("/debate/{debate_id}", status_code=200)
async def cancel_debate(debate_id: str) -> dict:
    task = _tasks.get(debate_id)
    if task is None or task.done():
        debate = _debates.get(debate_id) or get_debate(debate_id)
        if debate is None:
            raise HTTPException(status_code=404, detail="Debate not found")
        if debate.status not in (DebateStatus.pending, DebateStatus.running):
            raise HTTPException(status_code=409, detail=f"Debate is already {debate.status.value}")
    task.cancel()
    return {"debate_id": debate_id, "status": "cancelled"}


@app.get("/debate/{debate_id}/stream")
async def stream_debate(debate_id: str):
    if debate_id not in _debates:
        raise HTTPException(status_code=404, detail="Debate not found")

    queue = _streams.get(debate_id)
    if queue is None:
        raise HTTPException(status_code=410, detail="Stream no longer available")

    async def event_generator() -> AsyncGenerator[dict, None]:
        while True:
            item = await queue.get()
            if item is _SENTINEL:
                await queue.put(_SENTINEL)  # allow multiple consumers to drain cleanly
                break
            event: SSEEvent = item
            yield {"event": event.type, "data": json.dumps(event.data)}

    return EventSourceResponse(event_generator())


@app.get("/debates")
async def list_all_debates() -> list[dict]:
    return list_debates()


@app.get("/debate/{debate_id}")
async def get_debate_endpoint(debate_id: str) -> DebateResult:
    if debate_id in _debates:
        return _debates[debate_id]
    stored = get_debate(debate_id)
    if stored is None:
        raise HTTPException(status_code=404, detail="Debate not found")
    return stored
