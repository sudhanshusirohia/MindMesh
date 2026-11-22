from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path

from backend.models import ChatSession, DebateResult, DebateStatus, DirectResult

_DB_PATH = Path(__file__).parent.parent / "debates.db"


def init_db() -> None:
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS sessions (
                session_id  TEXT PRIMARY KEY,
                title       TEXT NOT NULL,
                created_at  TEXT NOT NULL,
                updated_at  TEXT NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS debates (
                debate_id       TEXT PRIMARY KEY,
                topic           TEXT NOT NULL,
                status          TEXT NOT NULL,
                created_at      TEXT NOT NULL,
                rounds_completed INTEGER NOT NULL DEFAULT 0,
                data            TEXT NOT NULL,
                session_id      TEXT
            )
        """)
        # Add rounds_completed column if upgrading from old schema
        try:
            conn.execute("ALTER TABLE debates ADD COLUMN rounds_completed INTEGER NOT NULL DEFAULT 0")
        except sqlite3.OperationalError:
            pass  # column already exists
        # Add session_id column if upgrading from old schema
        try:
            conn.execute("ALTER TABLE debates ADD COLUMN session_id TEXT")
        except sqlite3.OperationalError:
            pass  # column already exists

        conn.execute("""
            CREATE TABLE IF NOT EXISTS direct_messages (
                message_id  TEXT PRIMARY KEY,
                topic       TEXT NOT NULL,
                content     TEXT NOT NULL DEFAULT '',
                status      TEXT NOT NULL,
                created_at  TEXT NOT NULL,
                session_id  TEXT
            )
        """)

        conn.execute("""
            CREATE TABLE IF NOT EXISTS memories (
                id         TEXT PRIMARY KEY,
                content    TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                is_active  INTEGER NOT NULL DEFAULT 1
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS settings (
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
        """)

        # Reset any debates stuck as "running" from a previous crash
        conn.execute(
            "UPDATE debates SET status = ? WHERE status = ?",
            (DebateStatus.error.value, DebateStatus.running.value),
        )
        conn.commit()


def create_session(title: str) -> ChatSession:
    now = datetime.now(timezone.utc).isoformat()
    session = ChatSession(
        session_id=str(uuid.uuid4()),
        title=title[:50],
        created_at=now,
        updated_at=now,
    )
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute(
            "INSERT INTO sessions (session_id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
            (session.session_id, session.title, session.created_at, session.updated_at),
        )
        conn.commit()
    return session


def list_sessions() -> list[dict]:
    with sqlite3.connect(_DB_PATH) as conn:
        rows = conn.execute(
            """SELECT s.session_id, s.title, s.created_at, s.updated_at,
                      COUNT(d.debate_id) as debate_count
               FROM sessions s
               LEFT JOIN debates d ON d.session_id = s.session_id
               GROUP BY s.session_id
               ORDER BY s.updated_at DESC"""
        ).fetchall()
    return [
        {
            "session_id": session_id,
            "title": title,
            "created_at": created_at,
            "updated_at": updated_at,
            "debate_count": debate_count,
        }
        for session_id, title, created_at, updated_at, debate_count in rows
    ]


def get_session(session_id: str) -> ChatSession | None:
    with sqlite3.connect(_DB_PATH) as conn:
        row = conn.execute(
            "SELECT session_id, title, created_at, updated_at FROM sessions WHERE session_id = ?",
            (session_id,),
        ).fetchone()
    if row is None:
        return None
    return ChatSession(session_id=row[0], title=row[1], created_at=row[2], updated_at=row[3])


def update_session_timestamp(session_id: str) -> None:
    now = datetime.now(timezone.utc).isoformat()
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute(
            "UPDATE sessions SET updated_at = ? WHERE session_id = ?",
            (now, session_id),
        )
        conn.commit()


def update_session_title(session_id: str, title: str) -> None:
    now = datetime.now(timezone.utc).isoformat()
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute(
            "UPDATE sessions SET title = ?, updated_at = ? WHERE session_id = ?",
            (title[:50], now, session_id),
        )
        conn.commit()


def delete_session(session_id: str) -> None:
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute("DELETE FROM debates WHERE session_id = ?", (session_id,))
        conn.execute("DELETE FROM direct_messages WHERE session_id = ?", (session_id,))
        conn.execute("DELETE FROM sessions WHERE session_id = ?", (session_id,))
        conn.commit()


def list_debates_in_session(session_id: str) -> list[dict]:
    with sqlite3.connect(_DB_PATH) as conn:
        rows = conn.execute(
            "SELECT debate_id, topic, status, created_at, rounds_completed FROM debates WHERE session_id = ? ORDER BY created_at ASC",
            (session_id,),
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


def save_debate(debate: DebateResult, session_id: str | None = None) -> None:
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute(
            """INSERT OR REPLACE INTO debates
               (debate_id, topic, status, created_at, rounds_completed, data, session_id)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (
                debate.debate_id,
                debate.topic,
                debate.status.value,
                debate.created_at,
                len(debate.rounds),
                debate.model_dump_json(),
                session_id,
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


def get_debate_session_id(debate_id: str) -> str | None:
    with sqlite3.connect(_DB_PATH) as conn:
        row = conn.execute(
            "SELECT session_id FROM debates WHERE debate_id = ?", (debate_id,)
        ).fetchone()
    if row is None:
        return None
    return row[0]


# ── Direct messages ──────────────────────────────────────────────────────────

def save_direct_message(msg: DirectResult, session_id: str | None = None) -> None:
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute(
            """INSERT OR REPLACE INTO direct_messages
               (message_id, topic, content, status, created_at, session_id)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (msg.message_id, msg.topic, msg.content, msg.status, msg.created_at, session_id),
        )
        conn.commit()


def update_direct_message(msg: DirectResult) -> None:
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute(
            "UPDATE direct_messages SET content = ?, status = ? WHERE message_id = ?",
            (msg.content, msg.status, msg.message_id),
        )
        conn.commit()


def get_direct_message(message_id: str) -> DirectResult | None:
    with sqlite3.connect(_DB_PATH) as conn:
        row = conn.execute(
            "SELECT message_id, topic, content, status, created_at FROM direct_messages WHERE message_id = ?",
            (message_id,),
        ).fetchone()
    if row is None:
        return None
    return DirectResult(
        message_id=row[0], topic=row[1], content=row[2], status=row[3], created_at=row[4]
    )


def list_messages_in_session(session_id: str) -> list[dict]:
    """Return all debates and direct messages in this session, ordered by created_at."""
    with sqlite3.connect(_DB_PATH) as conn:
        rows = conn.execute(
            """
            SELECT 'debate' AS item_type, debate_id AS id, topic, status, created_at
              FROM debates WHERE session_id = ?
            UNION ALL
            SELECT 'direct' AS item_type, message_id AS id, topic, status, created_at
              FROM direct_messages WHERE session_id = ?
            ORDER BY created_at ASC
            """,
            (session_id, session_id),
        ).fetchall()
    return [
        {"item_type": t, "id": id_, "topic": topic, "status": status, "created_at": created_at}
        for t, id_, topic, status, created_at in rows
    ]


# ── Memories ──────────────────────────────────────────────────────────────────

def save_memory(content: str) -> dict:
    now = datetime.now(timezone.utc).isoformat()
    memory_id = str(uuid.uuid4())
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute(
            "INSERT INTO memories (id, content, created_at, updated_at, is_active) VALUES (?, ?, ?, ?, 1)",
            (memory_id, content, now, now),
        )
        conn.commit()
    return {"id": memory_id, "content": content, "created_at": now, "updated_at": now, "is_active": True}


def list_memories() -> list[dict]:
    with sqlite3.connect(_DB_PATH) as conn:
        rows = conn.execute(
            "SELECT id, content, created_at, updated_at, is_active FROM memories ORDER BY created_at DESC"
        ).fetchall()
    return [
        {"id": r[0], "content": r[1], "created_at": r[2], "updated_at": r[3], "is_active": bool(r[4])}
        for r in rows
    ]


def get_active_memories() -> list[str]:
    with sqlite3.connect(_DB_PATH) as conn:
        rows = conn.execute(
            "SELECT content FROM memories WHERE is_active = 1 ORDER BY created_at ASC"
        ).fetchall()
    return [r[0] for r in rows]


def update_memory(memory_id: str, content: str) -> None:
    now = datetime.now(timezone.utc).isoformat()
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute(
            "UPDATE memories SET content = ?, updated_at = ? WHERE id = ?",
            (content, now, memory_id),
        )
        conn.commit()


def delete_memory(memory_id: str) -> None:
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
        conn.commit()


def clear_all_memories() -> None:
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute("DELETE FROM memories")
        conn.commit()


# ── Settings ──────────────────────────────────────────────────────────────────

def get_setting(key: str, default: str = "") -> str:
    with sqlite3.connect(_DB_PATH) as conn:
        row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row[0] if row else default


def set_setting(key: str, value: str) -> None:
    with sqlite3.connect(_DB_PATH) as conn:
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
            (key, value),
        )
        conn.commit()
