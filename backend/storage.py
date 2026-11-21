from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from backend.models import DebateResult, DebateStatus

_DB_PATH = Path(__file__).parent.parent / "debates.db"


def init_db() -> None:
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS debates (
                debate_id       TEXT PRIMARY KEY,
                topic           TEXT NOT NULL,
                status          TEXT NOT NULL,
                created_at      TEXT NOT NULL,
                rounds_completed INTEGER NOT NULL DEFAULT 0,
                data            TEXT NOT NULL
            )
        """)
        # Add rounds_completed column if upgrading from old schema
        try:
            conn.execute("ALTER TABLE debates ADD COLUMN rounds_completed INTEGER NOT NULL DEFAULT 0")
        except sqlite3.OperationalError:
            pass  # column already exists

        # Reset any debates stuck as "running" from a previous crash
        conn.execute(
            "UPDATE debates SET status = ? WHERE status = ?",
            (DebateStatus.error.value, DebateStatus.running.value),
        )
        conn.commit()


def save_debate(debate: DebateResult) -> None:
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute(
            """INSERT OR REPLACE INTO debates
               (debate_id, topic, status, created_at, rounds_completed, data)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (
                debate.debate_id,
                debate.topic,
                debate.status.value,
                debate.created_at,
                len(debate.rounds),
                debate.model_dump_json(),
            ),
        )
        conn.commit()


def update_debate(debate: DebateResult) -> None:
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute(
            "UPDATE debates SET status = ?, rounds_completed = ?, data = ? WHERE debate_id = ?",
            (debate.status.value, len(debate.rounds), debate.model_dump_json(), debate.debate_id),
        )
        conn.commit()


def list_debates() -> list[dict]:
    with sqlite3.connect(_DB_PATH) as conn:
        rows = conn.execute(
            "SELECT debate_id, topic, status, created_at, rounds_completed FROM debates ORDER BY created_at DESC"
        ).fetchall()
    return [
        {
            "debate_id": debate_id,
            "topic": topic,
            "status": status,
            "created_at": created_at,
            "rounds_completed": rounds_completed,
        }
        for debate_id, topic, status, created_at, rounds_completed in rows
    ]


def get_debate(debate_id: str) -> DebateResult | None:
    with sqlite3.connect(_DB_PATH) as conn:
        row = conn.execute(
            "SELECT data FROM debates WHERE debate_id = ?", (debate_id,)
        ).fetchone()
    if row is None:
        return None
    return DebateResult.model_validate_json(row[0])
