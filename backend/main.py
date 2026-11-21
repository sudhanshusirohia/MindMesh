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
from backend.models import AgentName, AgentResponse, DebateRequest, DebateResult, DebateStatus, RoundResult, SSEEvent
from backend.storage import init_db, save_debate, update_debate, list_debates, get_debate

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


def _make_agents():
    return [ClaudeAgent(), ChatGPTAgent(), GeminiAgent()]


async def _cleanup_after(debate_id: str, delay: float) -> None:
    await asyncio.sleep(delay)
    _debates.pop(debate_id, None)
    _streams.pop(debate_id, None)
    _tasks.pop(debate_id, None)


async def _run_debate(debate_id: str, topic: str, rounds: int) -> None:
    queue = _streams[debate_id]
    debate = _debates[debate_id]
    debate.status = DebateStatus.running

    try:
        agents = _make_agents()
        orchestrator = DebateOrchestrator(agents)
        synthesizer = Synthesizer()

        # Track rounds directly from agent_response events — no double serialization
        current_round_responses: dict[int, list[AgentResponse]] = {}

        async for event in orchestrator.run(topic, rounds):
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
        final_report = await synthesizer.synthesize(topic, debate.rounds, successful_agents, queue)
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


@app.post("/debate", status_code=202)
async def start_debate(request: DebateRequest) -> dict:
    debate_id = str(uuid.uuid4())
    _debates[debate_id] = DebateResult(
        debate_id=debate_id,
        topic=request.topic,
        status=DebateStatus.pending,
    )
    save_debate(_debates[debate_id])
    _streams[debate_id] = asyncio.Queue()

    task = asyncio.create_task(_run_debate(debate_id, request.topic, request.rounds))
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
