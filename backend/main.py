from __future__ import annotations

import asyncio
import json
import uuid
from contextlib import asynccontextmanager
from typing import AsyncGenerator

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sse_starlette.sse import EventSourceResponse

from backend.agents.claude import ClaudeAgent
from backend.agents.chatgpt import ChatGPTAgent
from backend.agents.gemini import GeminiAgent
from backend.config import settings
from backend.debate.orchestrator import DebateOrchestrator
from backend.debate.synthesizer import Synthesizer
from backend.models import (
    AgentName, AgentResponse, Attachment, ChatRequest, ChatSession,
    DebateRequest, DebateResult, DebateStatus, DirectResult,
    RoundResult, SSEEvent,
)
from backend.router import IntentRouter
from backend.storage import (
    init_db, save_debate, update_debate, list_debates, get_debate,
    get_debate_session_id,
    create_session, list_sessions, get_session, update_session_timestamp,
    update_session_title, list_debates_in_session, delete_session,
    save_direct_message, update_direct_message, get_direct_message,
    list_messages_in_session,
    save_memory, list_memories, get_active_memories, update_memory,
    delete_memory, clear_all_memories, get_setting, set_setting,
)
from backend.memory_extractor import MemoryExtractor

# Active in-memory debates (cleared once complete + TTL passed)
_debates: dict[str, DebateResult] = {}
# SSE queues per debate
_streams: dict[str, asyncio.Queue] = {}
# Cancellable tasks per debate
_tasks: dict[str, asyncio.Task] = {}

# Chat entries (routing + either debate or direct)
_direct: dict[str, DirectResult] = {}
_chat_streams: dict[str, asyncio.Queue] = {}
_chat_tasks: dict[str, asyncio.Task] = {}

# Resume streams/tasks
_resume_streams: dict[str, asyncio.Queue] = {}
_resume_tasks: dict[str, asyncio.Task] = {}

_SENTINEL = object()
_MEM_TTL_SECONDS = 300  # remove completed items from memory after 5 min

_DIRECT_SYSTEM = (
    "You are MindMesh, a helpful AI assistant. "
    "Answer the user's question clearly and helpfully. "
    "Use markdown formatting where appropriate (headers, bullet points, code blocks). "
    "Be concise but thorough."
)


def _build_memory_context() -> str:
    """Return a memory block to prepend to prompts, or '' if disabled/empty."""
    if get_setting("memory_enabled", "true") != "true":
        return ""
    memories = get_active_memories()
    if not memories:
        return ""
    lines = "\n".join(f"- {m}" for m in memories)
    return f"=== User memories ===\n{lines}\n=== End of memories ===\n"


async def _extract_and_save_memories(topic: str, response_content: str) -> None:
    """Fire-and-forget: extract user facts and persist them."""
    if get_setting("memory_enabled", "true") != "true":
        return
    try:
        extractor = MemoryExtractor()
        facts = await extractor.extract(topic, response_content)
        for fact in facts:
            save_memory(fact)
    except Exception:
        pass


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


def _build_session_context(session_id: str | None, current_item_id: str = "") -> str:
    """Return a compact summary of all previously completed items in the session."""
    if not session_id:
        return ""
    try:
        history = list_messages_in_session(session_id)
    except Exception:
        return ""

    lines: list[str] = []
    for item in history:
        if item["id"] == current_item_id:
            continue
        if item["status"] != "complete":
            continue

        if item["item_type"] == "debate":
            debate = get_debate(item["id"])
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
                kp = "; ".join(summary.key_points[:2])
                lines.append(f'  {summary.agent.value.upper()} stance: {summary.stance} — {kp}')
            lines.append("")

        elif item["item_type"] == "direct":
            direct = get_direct_message(item["id"])
            if direct is None or not direct.content:
                continue
            lines.append(f'[Previous Q&A — Question: "{direct.topic}"]')
            truncated = direct.content[:500] + ("..." if len(direct.content) > 500 else "")
            lines.append(f'Answer: {truncated}')
            lines.append("")

    if not lines:
        return ""
    return (
        "=== Conversation history (previous exchanges in this session) ===\n\n"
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


async def _cleanup_chat_after(message_id: str, delay: float) -> None:
    await asyncio.sleep(delay)
    _direct.pop(message_id, None)
    _chat_streams.pop(message_id, None)
    _chat_tasks.pop(message_id, None)


async def _cleanup_resume_after(debate_id: str, delay: float) -> None:
    await asyncio.sleep(delay)
    _resume_streams.pop(debate_id, None)
    _resume_tasks.pop(debate_id, None)


async def _run_resume(debate_id: str) -> None:
    queue = _resume_streams[debate_id]
    try:
        debate = get_debate(debate_id)
        if debate is None:
            await queue.put(SSEEvent(type="error", data={"message": "Debate not found"}))
            return
        if debate.status not in (DebateStatus.error, DebateStatus.cancelled):
            await queue.put(SSEEvent(type="error", data={"message": f"Cannot resume debate with status '{debate.status.value}'"}))
            return

        total_rounds = debate.total_rounds or max(len(debate.rounds) + 1, settings.default_rounds)
        start_from = len(debate.rounds) + 1

        session_id = get_debate_session_id(debate_id)
        memory_context = _build_memory_context()
        sess_ctx = _build_session_context(session_id, debate_id)
        full_context = (memory_context + ("\n" + sess_ctx if sess_ctx else "")) if memory_context else sess_ctx

        debate.status = DebateStatus.running
        update_debate(debate)

        agent_instances = _make_agents()
        orchestrator = DebateOrchestrator(agent_instances)
        synthesizer = Synthesizer()

        current_round_responses: dict[int, list[AgentResponse]] = {}

        async for event in orchestrator.run(
            debate.topic,
            total_rounds,
            full_context,
            start_from_round=start_from,
            prior_completed_rounds=debate.rounds,
        ):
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

        successful_agents = {
            resp.agent
            for rr in debate.rounds
            for resp in rr.responses
            if not resp.error
        }
        final_report = await synthesizer.synthesize(debate.topic, debate.rounds, successful_agents, queue, full_context)
        debate.final_report = final_report
        debate.status = DebateStatus.complete
        update_debate(debate)

        await queue.put(SSEEvent(type="final_report", data=final_report.model_dump()))
        asyncio.create_task(_extract_and_save_memories(debate.topic, final_report.recommendation))
    except asyncio.CancelledError:
        stored = get_debate(debate_id)
        if stored:
            stored.status = DebateStatus.cancelled
            update_debate(stored)
        await queue.put(SSEEvent(type="error", data={"message": "Resume cancelled"}))
    except Exception as exc:
        stored = get_debate(debate_id)
        if stored:
            stored.status = DebateStatus.error
            update_debate(stored)
        await queue.put(SSEEvent(type="error", data={"message": str(exc)}))
    finally:
        await queue.put(_SENTINEL)
        asyncio.create_task(_cleanup_resume_after(debate_id, _MEM_TTL_SECONDS))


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


async def _run_chat(
    message_id: str,
    topic: str,
    rounds: int,
    agents: list[str] | None,
    model_overrides: dict[str, str] | None,
    session_id: str | None,
    attachments: list[Attachment] | None = None,
) -> None:
    queue = _chat_streams[message_id]
    memory_context = _build_memory_context()
    session_context = _build_session_context(session_id)
    if memory_context:
        session_context = memory_context + ("\n" + session_context if session_context else "")

    try:
        router = IntentRouter()
        atts = attachments or []
        att_summary = ""
        if atts:
            imgs = sum(1 for a in atts if a.attachment_type == "image")
            txts = sum(1 for a in atts if a.attachment_type == "text")
            parts = []
            if imgs:
                parts.append(f"{imgs} image{'s' if imgs > 1 else ''} attached")
            if txts:
                parts.append(f"{txts} text file{'s' if txts > 1 else ''} attached")
            att_summary = f"[{', '.join(parts)}]"
        mode = await router.classify(topic, att_summary)

        if mode == "debate":
            debate_id = str(uuid.uuid4())
            await queue.put(SSEEvent(type="router_decision", data={"mode": "debate", "debate_id": debate_id}))

            _debates[debate_id] = DebateResult(
                debate_id=debate_id,
                topic=topic,
                status=DebateStatus.pending,
                total_rounds=rounds,
            )
            save_debate(_debates[debate_id], session_id=session_id)
            if session_id:
                update_session_timestamp(session_id)

            # Run debate inline, writing into the same queue
            debate = _debates[debate_id]
            debate.status = DebateStatus.running
            current_round_responses: dict[int, list[AgentResponse]] = {}

            agent_instances = _make_agents(agents, model_overrides)
            orchestrator = DebateOrchestrator(agent_instances)
            synthesizer = Synthesizer()
            _sess_ctx = _build_session_context(session_id, debate_id)
            full_context = (memory_context + ("\n" + _sess_ctx if _sess_ctx else "")) if memory_context else _sess_ctx

            async for event in orchestrator.run(topic, rounds, full_context, attachments):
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

            successful_agents = {
                resp.agent
                for rr in debate.rounds
                for resp in rr.responses
                if not resp.error
            }
            final_report = await synthesizer.synthesize(topic, debate.rounds, successful_agents, queue, full_context)
            debate.final_report = final_report
            debate.status = DebateStatus.complete
            update_debate(debate)

            await queue.put(SSEEvent(type="final_report", data=final_report.model_dump()))
            asyncio.create_task(_extract_and_save_memories(topic, final_report.recommendation))

        else:  # direct
            await queue.put(SSEEvent(type="router_decision", data={"mode": "direct"}))

            msg = DirectResult(message_id=message_id, topic=topic, status="pending")
            _direct[message_id] = msg
            save_direct_message(msg, session_id=session_id)
            if session_id:
                update_session_timestamp(session_id)

            await queue.put(SSEEvent(type="direct_start", data={}))

            user_text = (session_context + "\n\n" if session_context else "") + topic
            # Build multipart content if images are attached
            atts = attachments or []
            text_parts = [user_text]
            for a in atts:
                if a.attachment_type == "text":
                    text_parts.append(f"\n\n--- Attached file: {a.name} ---\n{a.data}\n---")
            combined = "".join(text_parts)
            images = [a for a in atts if a.attachment_type == "image"]
            if images:
                user_content: str | list = [{"type": "text", "text": combined}] + [
                    {"type": "image_url", "image_url": {"url": f"data:{a.mime_type};base64,{a.data}"}}
                    for a in images
                ]
            else:
                user_content = combined

            async with httpx.AsyncClient() as client:
                response = await client.post(
                    settings.llm_wrapper_url + "/v1/chat/completions",
                    json={
                        "model": settings.claude_model,
                        "messages": [
                            {"role": "system", "content": _DIRECT_SYSTEM},
                            {"role": "user", "content": user_content},
                        ],
                        "max_tokens": 2048,
                    },
                    timeout=90.0,
                )
                response.raise_for_status()
                data = response.json()

            content = data["choices"][0]["message"]["content"] or ""
            msg.content = content
            msg.status = "complete"
            update_direct_message(msg)

            await queue.put(SSEEvent(type="direct_chunk", data={"text": content}))
            await queue.put(SSEEvent(type="direct_end", data={"content": content}))
            asyncio.create_task(_extract_and_save_memories(topic, content))

    except asyncio.CancelledError:
        await queue.put(SSEEvent(type="error", data={"message": "Cancelled"}))
    except Exception as exc:
        await queue.put(SSEEvent(type="error", data={"message": str(exc)}))
    finally:
        await queue.put(_SENTINEL)
        asyncio.create_task(_cleanup_chat_after(message_id, _MEM_TTL_SECONDS))


# ── Session endpoints ─────────────────────────────────────────────────────────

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


@app.get("/sessions/{session_id}/messages")
async def list_session_messages_endpoint(session_id: str) -> list[dict]:
    if get_session(session_id) is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return list_messages_in_session(session_id)


# ── Chat endpoint (router → debate or direct) ─────────────────────────────────

@app.post("/chat", status_code=202)
async def start_chat(request: ChatRequest) -> dict:
    message_id = str(uuid.uuid4())
    _chat_streams[message_id] = asyncio.Queue()

    task = asyncio.create_task(_run_chat(
        message_id, request.topic, request.rounds,
        request.agents, request.model_overrides, request.session_id,
        request.attachments or None,
    ))
    _chat_tasks[message_id] = task

    return {"message_id": message_id}


@app.delete("/chat/{message_id}", status_code=200)
async def cancel_chat(message_id: str) -> dict:
    task = _chat_tasks.get(message_id)
    if task and not task.done():
        task.cancel()
    return {"message_id": message_id, "status": "cancelled"}


@app.get("/chat/{message_id}/stream")
async def stream_chat(message_id: str):
    queue = _chat_streams.get(message_id)
    if queue is None:
        raise HTTPException(status_code=410, detail="Stream not available")

    async def event_generator() -> AsyncGenerator[dict, None]:
        while True:
            item = await queue.get()
            if item is _SENTINEL:
                await queue.put(_SENTINEL)
                break
            event: SSEEvent = item
            yield {"event": event.type, "data": json.dumps(event.data)}

    return EventSourceResponse(event_generator())


# ── Direct message fetch ───────────────────────────────────────────────────────

@app.get("/direct/{message_id}")
async def get_direct_message_endpoint(message_id: str) -> DirectResult:
    if message_id in _direct:
        return _direct[message_id]
    stored = get_direct_message(message_id)
    if stored is None:
        raise HTTPException(status_code=404, detail="Direct message not found")
    return stored


# ── Debate endpoints (kept for backwards compat + direct access) ──────────────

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
                await queue.put(_SENTINEL)
                break
            event: SSEEvent = item
            yield {"event": event.type, "data": json.dumps(event.data)}

    return EventSourceResponse(event_generator())


@app.post("/debate/{debate_id}/resume", status_code=202)
async def resume_debate(debate_id: str) -> dict:
    if debate_id in _resume_streams:
        raise HTTPException(status_code=409, detail="Resume already in progress")
    debate = get_debate(debate_id)
    if debate is None:
        raise HTTPException(status_code=404, detail="Debate not found")
    if debate.status not in (DebateStatus.error, DebateStatus.cancelled):
        raise HTTPException(status_code=409, detail=f"Cannot resume debate with status '{debate.status.value}'")
    _resume_streams[debate_id] = asyncio.Queue()
    task = asyncio.create_task(_run_resume(debate_id))
    _resume_tasks[debate_id] = task
    return {"debate_id": debate_id}


@app.get("/debate/{debate_id}/resume/stream")
async def stream_resume(debate_id: str):
    queue = _resume_streams.get(debate_id)
    if queue is None:
        raise HTTPException(status_code=410, detail="Resume stream not available")

    async def event_generator() -> AsyncGenerator[dict, None]:
        while True:
            item = await queue.get()
            if item is _SENTINEL:
                await queue.put(_SENTINEL)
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


# ── Memory endpoints ───────────────────────────────────────────────────────────

@app.get("/memories")
async def list_memories_endpoint() -> list[dict]:
    return list_memories()


@app.post("/memories", status_code=201)
async def add_memory_endpoint(body: dict) -> dict:
    content = str(body.get("content", "")).strip()
    if not content:
        raise HTTPException(status_code=422, detail="content is required")
    return save_memory(content)


@app.put("/memories/{memory_id}", status_code=200)
async def update_memory_endpoint(memory_id: str, body: dict) -> dict:
    content = str(body.get("content", "")).strip()
    if not content:
        raise HTTPException(status_code=422, detail="content is required")
    update_memory(memory_id, content)
    return {"id": memory_id, "content": content}


@app.delete("/memories/{memory_id}", status_code=200)
async def delete_memory_endpoint(memory_id: str) -> dict:
    delete_memory(memory_id)
    return {"id": memory_id, "deleted": True}


@app.delete("/memories", status_code=200)
async def clear_memories_endpoint() -> dict:
    clear_all_memories()
    return {"deleted": True}


# ── Settings endpoints ─────────────────────────────────────────────────────────

@app.get("/settings/memory")
async def get_memory_setting() -> dict:
    return {"enabled": get_setting("memory_enabled", "true") == "true"}


@app.put("/settings/memory", status_code=200)
async def set_memory_setting(body: dict) -> dict:
    enabled = bool(body.get("enabled", True))
    set_setting("memory_enabled", "true" if enabled else "false")
    return {"enabled": enabled}
