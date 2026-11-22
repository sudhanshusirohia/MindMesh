from __future__ import annotations

import asyncio
import logging
from abc import ABC, abstractmethod

from backend.models import AgentName, AgentResponse, Attachment, RoundResult

logger = logging.getLogger(__name__)

_RETRY_DELAY = 2.0  # seconds between model attempts


class BaseAgent(ABC):
    name: AgentName
    fallback_models: list[str] = []  # subclasses define ordered fallback chain

    @abstractmethod
    async def _call(
        self,
        topic: str,
        round_number: int,
        prior_rounds: list[RoundResult],
        session_context: str = "",
        attachments: list[Attachment] | None = None,
    ) -> AgentResponse:
        """Single attempt using self._model — implemented by each agent."""
        ...

    async def respond(
        self,
        topic: str,
        round_number: int,
        prior_rounds: list[RoundResult],
        session_context: str = "",
        attachments: list[Attachment] | None = None,
    ) -> AgentResponse:
        primary = self._model  # type: ignore[attr-defined]
        candidates = [primary] + [m for m in self.fallback_models if m != primary]

        last_exc: Exception | None = None
        for model in candidates:
            self._model = model  # type: ignore[attr-defined]
            try:
                result = await self._call(topic, round_number, prior_rounds, session_context, attachments)
                if model != primary:
                    logger.info("%s fell back to %s successfully", self.name.value, model)
                return result
            except Exception as exc:
                last_exc = exc
                logger.warning(
                    "%s round %d failed with %s: %s%s",
                    self.name.value, round_number, model, exc,
                    " — trying next model" if model != candidates[-1] else "",
                )
                if model != candidates[-1]:
                    await asyncio.sleep(_RETRY_DELAY)

        raise last_exc  # type: ignore[misc]

    def _build_transcript(self, prior_rounds: list[RoundResult]) -> str:
        if not prior_rounds:
            return ""
        lines: list[str] = ["--- Prior debate transcript ---"]
        for rr in prior_rounds:
            lines.append(f"\n[Round {rr.round}]")
            for resp in rr.responses:
                lines.append(f"{resp.agent.value.upper()}: {resp.content}")
        lines.append("--- End of transcript ---")
        return "\n".join(lines)

    def _build_content(
        self,
        text: str,
        attachments: list[Attachment] | None,
    ) -> str | list:
        """Build an OpenAI-compatible message content (str or vision list)."""
        if not attachments:
            return text

        # Append text-file contents inline
        text_parts = [text]
        for a in attachments:
            if a.attachment_type == "text":
                text_parts.append(f"\n\n--- Attached file: {a.name} ---\n{a.data}\n---")
        combined_text = "".join(text_parts)

        images = [a for a in attachments if a.attachment_type == "image"]
        if not images:
            return combined_text

        # Vision content array
        content: list[dict] = [{"type": "text", "text": combined_text}]
        for img in images:
            content.append({
                "type": "image_url",
                "image_url": {"url": f"data:{img.mime_type};base64,{img.data}"},
            })
        return content
