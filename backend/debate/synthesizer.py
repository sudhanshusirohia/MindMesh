from __future__ import annotations

import asyncio
import json
import logging

import httpx

from backend.config import settings
from backend.models import AgentName, AgentSummary, FinalReport, RoundResult, SSEEvent

logger = logging.getLogger(__name__)

_SYNTHESIS_SYSTEM = (
    "You are a neutral debate analyst. Your job is to read a multi-AI debate transcript and "
    "produce a structured synthesis. You must respond with valid JSON matching this schema:\n"
    "{\n"
    '  "agent_summaries": [\n'
    '    {"agent": "<name>", "key_points": ["..."], "stance": "<one-sentence stance>"}\n'
    "  ],\n"
    '  "agreements": ["..."],\n'
    '  "disagreements": ["..."],\n'
    '  "recommendation": "<markdown-formatted actionable recommendation with bullet points or numbered steps>"\n'
    "}\n"
    "For the recommendation field, use markdown formatting: use `**bold**` for emphasis, "
    "`- ` or `1. ` for lists, and `\\n\\n` between paragraphs. Be objective and concise."
)

# Preference order for synthesis model
_MODEL_PREFERENCE = [AgentName.claude, AgentName.gemini, AgentName.chatgpt]
_MODEL_MAP = {
    AgentName.claude: settings.claude_model,
    AgentName.chatgpt: settings.chatgpt_model,
    AgentName.gemini: settings.gemini_model,
}


def _pick_model(successful_agents: set[AgentName]) -> str:
    for agent in _MODEL_PREFERENCE:
        if agent in successful_agents:
            return _MODEL_MAP[agent]
    # Fall back to claude even if it errored — synthesis is a fresh call
    return settings.claude_model


class Synthesizer:
    async def synthesize(
        self,
        topic: str,
        rounds: list[RoundResult],
        successful_agents: set[AgentName],
        queue: asyncio.Queue,
        session_context: str = "",
    ) -> FinalReport:
        transcript_lines: list[str] = [f"Debate topic: {topic}\n"]
        for rr in rounds:
            transcript_lines.append(f"[Round {rr.round}]")
            for resp in rr.responses:
                if not resp.error:
                    transcript_lines.append(f"{resp.agent.value.upper()}: {resp.content}")
            transcript_lines.append("")

        transcript = "\n".join(transcript_lines)
        context_prefix = f"{session_context}\n\n" if session_context else ""
        prompt = f"{context_prefix}Here is the full debate transcript:\n\n{transcript}\n\nProduce the JSON synthesis now."
        model = _pick_model(successful_agents)

        logger.info("Synthesizing with model: %s", model)

        async with httpx.AsyncClient() as client:
            response = await client.post(
                settings.llm_wrapper_url + "/v1/chat/completions",
                json={
                    "model": model,
                    "messages": [
                        {"role": "system", "content": _SYNTHESIS_SYSTEM},
                        {"role": "user", "content": prompt},
                    ],
                    "max_tokens": 1024,
                },
                timeout=90.0,
            )
            response.raise_for_status()
            resp_json = response.json()

        raw = (resp_json["choices"][0]["message"]["content"] or "").strip()

        # Emit the full raw text so the frontend can show it while we parse
        if raw:
            await queue.put(SSEEvent(type="synthesis_chunk", data={"text": raw}))

        # Strip markdown code fences if present
        if raw.startswith("```"):
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]
        raw = raw.strip()

        parsed = json.loads(raw)

        agent_summaries = [
            AgentSummary(
                agent=AgentName(s["agent"].lower()),
                key_points=s["key_points"],
                stance=s["stance"],
            )
            for s in parsed["agent_summaries"]
        ]

        return FinalReport(
            topic=topic,
            rounds_completed=len(rounds),
            agent_summaries=agent_summaries,
            agreements=parsed.get("agreements", []),
            disagreements=parsed.get("disagreements", []),
            recommendation=parsed["recommendation"],
        )
