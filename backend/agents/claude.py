from __future__ import annotations

import httpx

from backend.agents.base import BaseAgent
from backend.config import settings
from backend.models import AgentName, AgentResponse, Attachment, RoundResult

_SYSTEM_PROMPT = (
    "You are Claude, an AI assistant made by Anthropic. You are participating in a structured "
    "multi-AI debate. Engage thoughtfully with the topic, present your reasoning clearly, "
    "and — where prior rounds exist — respond to and build on the arguments made by other AI systems. "
    "Aim for 200-350 words per response — detailed enough to make substantive points, concise enough to stay focused."
)


class ClaudeAgent(BaseAgent):
    name = AgentName.claude
    fallback_models = [
        "claude/claude-sonnet-4-6",
        "claude/claude-haiku-4-5-20251001",
        "claude/claude-3-5-sonnet-20241022",
        "claude/claude-3-5-haiku-20241022",
    ]

    def __init__(self, model: str | None = None) -> None:
        self._model = model or settings.claude_model

    async def _call(
        self,
        topic: str,
        round_number: int,
        prior_rounds: list[RoundResult],
        session_context: str = "",
        attachments: list[Attachment] | None = None,
    ) -> AgentResponse:
        transcript = self._build_transcript(prior_rounds)
        user_text = (session_context + "\n\n" if session_context else "") + (
            f"Debate topic: {topic}\n\n"
            f"This is round {round_number}.\n"
            + (f"\n{transcript}\n\nNow provide your round {round_number} response." if transcript else "Provide your opening argument.")
        )
        user_content = self._build_content(user_text, attachments if round_number == 1 else None)

        async with httpx.AsyncClient() as client:
            response = await client.post(
                settings.llm_wrapper_url + "/v1/chat/completions",
                json={
                    "model": self._model,
                    "messages": [
                        {"role": "system", "content": _SYSTEM_PROMPT},
                        {"role": "user", "content": user_content},
                    ],
                    "max_tokens": 1024,
                },
                timeout=120.0,
            )
            response.raise_for_status()
            data = response.json()

        content = data["choices"][0]["message"]["content"] or ""
        return AgentResponse(agent=self.name, round=round_number, content=content)
