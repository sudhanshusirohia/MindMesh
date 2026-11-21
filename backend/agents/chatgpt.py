from __future__ import annotations

import httpx

from backend.agents.base import BaseAgent
from backend.config import settings
from backend.models import AgentName, AgentResponse, RoundResult

_SYSTEM_PROMPT = (
    "You are ChatGPT, an AI assistant made by OpenAI. You are participating in a structured "
    "multi-AI debate. Engage thoughtfully with the topic, present your reasoning clearly, "
    "and — where prior rounds exist — respond to and build on the arguments made by other AI systems. "
    "Be concise: 150-250 words per response."
)


class ChatGPTAgent(BaseAgent):
    name = AgentName.chatgpt

    async def _call(
        self,
        topic: str,
        round_number: int,
        prior_rounds: list[RoundResult],
    ) -> AgentResponse:
        transcript = self._build_transcript(prior_rounds)
        user_content = (
            f"Debate topic: {topic}\n\n"
            f"This is round {round_number}.\n"
            + (f"\n{transcript}\n\nNow provide your round {round_number} response." if transcript else "Provide your opening argument.")
        )

        async with httpx.AsyncClient() as client:
            response = await client.post(
                settings.llm_wrapper_url + "/v1/chat/completions",
                json={
                    "model": settings.chatgpt_model,
                    "messages": [
                        {"role": "system", "content": _SYSTEM_PROMPT},
                        {"role": "user", "content": user_content},
                    ],
                    "max_tokens": 512,
                },
                timeout=120.0,
            )
            response.raise_for_status()
            data = response.json()

        content = data["choices"][0]["message"]["content"] or ""
        return AgentResponse(agent=self.name, round=round_number, content=content)
