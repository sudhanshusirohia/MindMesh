from __future__ import annotations

import asyncio
import logging
from abc import ABC, abstractmethod

from backend.models import AgentName, AgentResponse, RoundResult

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
    ) -> AgentResponse:
        """Single attempt using self._model — implemented by each agent."""
        ...

    async def respond(
        self,
        topic: str,
        round_number: int,
        prior_rounds: list[RoundResult],
        session_context: str = "",
    ) -> AgentResponse:
        # Build ordered list: primary model first, then fallbacks (deduped)
        primary = self._model  # type: ignore[attr-defined]
        candidates = [primary] + [m for m in self.fallback_models if m != primary]

        last_exc: Exception | None = None
        for model in candidates:
            self._model = model  # type: ignore[attr-defined]
            try:
                result = await self._call(topic, round_number, prior_rounds, session_context)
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
