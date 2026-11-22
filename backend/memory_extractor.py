from __future__ import annotations

import json

import httpx

from backend.config import settings

_SYSTEM = (
    "You are a memory extraction assistant. "
    "Your job is to extract 0–5 short, useful facts about the USER from a conversation. "
    "Focus on: name, job, company, projects, tech stack preferences, tools, goals, or any personal context. "
    "Each fact should be a single concise sentence starting with 'User'. "
    "Return a JSON array of strings. If nothing worth remembering, return [].\n"
    "Examples: "
    '["User works on a TypeScript + React project called MindMesh", '
    '"User prefers inline styles over CSS frameworks", '
    '"User works at Anthropic as an engineer"]'
)


class MemoryExtractor:
    async def extract(self, topic: str, response_content: str) -> list[str]:
        """Extract user facts from a conversation. Returns [] on any failure."""
        conversation = f"User asked: {topic}\n\nAssistant responded: {response_content[:2000]}"
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.post(
                    settings.llm_wrapper_url + "/v1/chat/completions",
                    json={
                        "model": settings.claude_model,
                        "messages": [
                            {"role": "system", "content": _SYSTEM},
                            {"role": "user", "content": conversation},
                        ],
                        "max_tokens": 512,
                    },
                    timeout=30.0,
                )
                resp.raise_for_status()
                data = resp.json()

            raw = data["choices"][0]["message"]["content"] or "[]"
            # Strip markdown code fences if present
            raw = raw.strip()
            if raw.startswith("```"):
                raw = raw.split("```")[1]
                if raw.startswith("json"):
                    raw = raw[4:]
            facts = json.loads(raw)
            if isinstance(facts, list):
                return [str(f).strip() for f in facts if str(f).strip()]
        except Exception:
            pass
        return []
