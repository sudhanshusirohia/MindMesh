from __future__ import annotations

import asyncio
import logging
from abc import ABC, abstractmethod

from backend.models import AgentName, AgentResponse, RoundResult

logger = logging.getLogger(__name__)

_MAX_RETRIES = 2
_RETRY_DELAY = 2.0  # seconds between retries


class BaseAgent(ABC):
    name: AgentName

    @abstractmethod
    async def _call(
        self,
        topic: str,
        round_number: int,
        prior_rounds: list[RoundResult],
    ) -> AgentResponse:
        """Single attempt — implemented by each agent."""
        ...

    async def respond(
        self,
        topic: str,
        round_number: int,
        prior_rounds: list[RoundResult],
    ) -> AgentResponse:
        last_exc: Exception | None = None
        for attempt in range(1, _MAX_RETRIES + 1):
            try:
                return await self._call(topic, round_number, prior_rounds)
            except Exception as exc:
                last_exc = exc
                if attempt < _MAX_RETRIES:
                    logger.warning(
                        "%s round %d attempt %d failed: %s — retrying in %.1fs",
                        self.name.value, round_number, attempt, exc, _RETRY_DELAY,
                    )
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
