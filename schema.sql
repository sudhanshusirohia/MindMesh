-- MindMesh database schema
-- This file documents the SQLite schema used by debates.db
-- The actual .db file is excluded from version control via .gitignore

CREATE TABLE IF NOT EXISTS sessions (
    session_id  TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS debates (
    debate_id        TEXT PRIMARY KEY,
    topic            TEXT NOT NULL,
    status           TEXT NOT NULL,
    created_at       TEXT NOT NULL,
    rounds_completed INTEGER NOT NULL DEFAULT 0,
    data             TEXT NOT NULL,
    session_id       TEXT
);

CREATE TABLE IF NOT EXISTS direct_messages (
    message_id  TEXT PRIMARY KEY,
    topic       TEXT NOT NULL,
    content     TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    session_id  TEXT
);

CREATE TABLE IF NOT EXISTS memories (
    id         TEXT PRIMARY KEY,
    content    TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    is_active  INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
