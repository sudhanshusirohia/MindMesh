from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, Field


class AgentName(str, Enum):
    claude = "claude"
    chatgpt = "chatgpt"
    gemini = "gemini"
    synthesizer = "synthesizer"


class DebateStatus(str, Enum):
    pending = "pending"
    running = "running"
    complete = "complete"
    error = "error"
    cancelled = "cancelled"


class DebateRequest(BaseModel):
    topic: str = Field(..., min_length=3, max_length=500)
    rounds: int = Field(default=3, ge=1, le=5)
    session_id: str | None = None
    agents: list[str] | None = None  # subset of ['claude', 'chatgpt', 'gemini']
    model_overrides: dict[str, str] | None = None  # e.g. {'claude': 'claude/claude-opus-4-6'}


class AgentResponse(BaseModel):
    agent: AgentName
    round: int
    content: str
    error: bool = False


class RoundResult(BaseModel):
    round: int
    responses: list[AgentResponse]


class AgentSummary(BaseModel):
    agent: AgentName
    key_points: list[str]
    stance: str


class FinalReport(BaseModel):
    topic: str
    rounds_completed: int
    agent_summaries: list[AgentSummary]
    agreements: list[str]
    disagreements: list[str]
    recommendation: str


class DebateResult(BaseModel):
    debate_id: str
    topic: str
    rounds: list[RoundResult] = Field(default_factory=list)
    final_report: FinalReport | None = None
    status: DebateStatus = DebateStatus.pending
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    total_rounds: int = 3


class Attachment(BaseModel):
    name: str
    mime_type: str
    data: str                              # base64 for images; plain text for text files
    attachment_type: Literal["image", "text"]


class ChatRequest(BaseModel):
    topic: str = Field(..., min_length=1, max_length=2000)
    rounds: int = Field(default=3, ge=1, le=5)
    session_id: str | None = None
    agents: list[str] | None = None
    model_overrides: dict[str, str] | None = None
    attachments: list[Attachment] = Field(default_factory=list)


class DirectResult(BaseModel):
    message_id: str
    topic: str
    content: str = ""
    status: str = "pending"  # pending | complete | error
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class ChatSession(BaseModel):
    session_id: str
    title: str
    created_at: str
    updated_at: str
    debate_count: int = 0


class ChatSessionSummary(BaseModel):
    session_id: str
    title: str
    created_at: str
    updated_at: str
    debate_count: int


# SSE event payloads
class SSEEvent(BaseModel):
    type: str  # "round_start" | "agent_response" | "round_end" | "synthesis_start" | "synthesis_chunk" | "final_report" | "error"
    data: Any
