from __future__ import annotations

import json
import logging

import httpx

from backend.config import settings

logger = logging.getLogger(__name__)

_SYSTEM_PROMPT = (
    "You are a routing assistant for MindMesh, a multi-AI debate platform.\n\n"
    "Decide if the user's message should be:\n"
    "- 'debate': benefits from multiple AI perspectives (opinions, trade-offs, strategy, "
    "'should I', controversial topics, design decisions, philosophical questions, "
    "comparisons between approaches, pros/cons analysis)\n"
    "- 'direct': has a clear answer without needing debate (factual lookup, how-to guides, "
    "code help, math, definitions, greetings, follow-up clarifications, simple requests, "
    "explanations of concepts)\n\n"
    "Respond with ONLY valid JSON: {\"mode\": \"debate\"} or {\"mode\": \"direct\"}"
)


class IntentRouter:
    async def classify(self, message: str, attachment_summary: str = "") -> str:
        """Return 'debate' or 'direct'. Defaults to 'debate' on any failure."""
        content = f"User message: {message}"
        if attachment_summary:
            content += f"\n{attachment_summary}"
        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    settings.llm_wrapper_url + "/v1/chat/completions",
                    json={
                        "model": settings.claude_model,
                        "messages": [
                            {"role": "system", "content": _SYSTEM_PROMPT},
                            {"role": "user", "content": content},
                        ],
                        "max_tokens": 20,
                    },
                    timeout=15.0,
                )
                response.raise_for_status()
                data = response.json()
            text = (data["choices"][0]["message"]["content"] or "").strip()
            if text.startswith("```"):
                text = text.split("```")[1]
                if text.startswith("json"):
                    text = text[4:]
            text = text.strip()
            parsed = json.loads(text)
            mode = parsed.get("mode", "debate")
            return mode if mode in ("debate", "direct") else "debate"
        except Exception as exc:
            logger.warning("Router classification failed: %s — defaulting to debate", exc)
            return "debate"
