from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator

from backend.agents.base import BaseAgent
from backend.models import AgentResponse, Attachment, RoundResult, SSEEvent


class DebateOrchestrator:
    def __init__(self, agents: list[BaseAgent]) -> None:
        self._agents = agents

    async def run(
        self,
        topic: str,
        num_rounds: int,
        session_context: str = "",
        attachments: list[Attachment] | None = None,
        start_from_round: int = 1,
        prior_completed_rounds: list[RoundResult] | None = None,
    ) -> AsyncGenerator[SSEEvent, None]:
        # Seed context with successful responses from prior completed rounds
        prior_rounds: list[RoundResult] = []
        if prior_completed_rounds:
            for rr in prior_completed_rounds:
                good = [r for r in rr.responses if not r.error]
                prior_rounds.append(RoundResult(round=rr.round, responses=good))

        for round_num in range(start_from_round, num_rounds + 1):
            yield SSEEvent(type="round_start", data={"round": round_num})

            # Call all agents in parallel; capture individual failures
            tasks = [
                agent.respond(topic, round_num, prior_rounds, session_context, attachments)
                for agent in self._agents
            ]
            results = await asyncio.gather(*tasks, return_exceptions=True)

            responses: list[AgentResponse] = []
            for agent, result in zip(self._agents, results):
                if isinstance(result, Exception):
                    responses.append(AgentResponse(
                        agent=agent.name,
                        round=round_num,
                        content=str(result),
                        error=True,
                    ))
                else:
                    responses.append(result)

            # Only pass successful responses as context for future rounds/synthesis
            good_responses = [r for r in responses if not r.error]
            round_result = RoundResult(round=round_num, responses=responses)
            prior_rounds.append(RoundResult(round=round_num, responses=good_responses))

            for resp in responses:
                yield SSEEvent(
                    type="agent_response",
                    data={
                        "round": round_num,
                        "agent": resp.agent.value,
                        "content": resp.content,
                        "error": resp.error,
                    },
                )

            yield SSEEvent(
                type="round_end",
                data={"round": round_num, "responses": [r.model_dump() for r in responses]},
            )

    async def run_and_collect(
        self,
        topic: str,
        num_rounds: int,
    ) -> list[RoundResult]:
        prior_rounds: list[RoundResult] = []

        all_rounds: list[RoundResult] = []

        for round_num in range(1, num_rounds + 1):
            tasks = [
                agent.respond(topic, round_num, prior_rounds)
                for agent in self._agents
            ]
            results = await asyncio.gather(*tasks, return_exceptions=True)
            responses: list[AgentResponse] = []
            for agent, result in zip(self._agents, results):
                if isinstance(result, Exception):
                    responses.append(AgentResponse(
                        agent=agent.name,
                        round=round_num,
                        content=str(result),
                        error=True,
                    ))
                else:
                    responses.append(result)
            good_responses = [r for r in responses if not r.error]
            prior_rounds.append(RoundResult(round=round_num, responses=good_responses))
            all_rounds.append(RoundResult(round=round_num, responses=responses))

        return all_rounds
