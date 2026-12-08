"""
DANER Memory - SQLite-backed contextual memory
Adapted from JARVIS (MIT License) for OMNITRIX platform.
"""
import json
import logging
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from daner.config import MEMORY_DB_PATH, CONTEXT_RECENT_MESSAGES, MAX_CONTEXT_MESSAGES

logger = logging.getLogger("daner.memory.storage")


class MemoryStore:
    def __init__(self, db_path: Path = MEMORY_DB_PATH):
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _init_db(self):
        with sqlite3.connect(str(self.db_path)) as conn:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("""
                CREATE TABLE IF NOT EXISTS conversations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    timestamp TEXT NOT NULL
                )
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS facts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id TEXT NOT NULL,
                    category TEXT NOT NULL,
                    subject TEXT NOT NULL,
                    value TEXT NOT NULL,
                    confidence REAL DEFAULT 0.5,
                    created_at TEXT NOT NULL
                )
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS preferences (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id TEXT NOT NULL,
                    key TEXT NOT NULL,
                    value TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS task_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id TEXT NOT NULL,
                    command TEXT NOT NULL,
                    status TEXT NOT NULL,
                    result TEXT,
                    timestamp TEXT NOT NULL
                )
            """)
            conn.execute("CREATE INDEX IF NOT EXISTS idx_conv_user ON conversations(user_id, id DESC)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_facts_user ON facts(user_id)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_task_user ON task_history(user_id, id DESC)")

    # ── Conversation history ──
    def add_message(self, user_id: str, role: str, content: str):
        with sqlite3.connect(str(self.db_path)) as conn:
            conn.execute(
                "INSERT INTO conversations (user_id, role, content, timestamp) VALUES (?, ?, ?, ?)",
                (user_id, role, content, datetime.now(timezone.utc).isoformat()),
            )

    def get_recent_messages(self, user_id: str, limit: int = CONTEXT_RECENT_MESSAGES) -> list[dict]:
        with sqlite3.connect(str(self.db_path)) as conn:
            conn.row_factory = sqlite3.Row
            rows = conn.execute(
                "SELECT role, content FROM conversations WHERE user_id=? ORDER BY id DESC LIMIT ?",
                (user_id, limit),
            ).fetchall()
        return [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]

    # ── Facts ──
    def add_fact(self, user_id: str, category: str, subject: str, value: str, confidence: float = 0.5):
        with sqlite3.connect(str(self.db_path)) as conn:
            conn.execute(
                "INSERT INTO facts (user_id, category, subject, value, confidence, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (user_id, category, subject, value, confidence, datetime.now(timezone.utc).isoformat()),
            )

    def get_facts(self, user_id: str, min_confidence: float = 0.3) -> list[dict]:
        with sqlite3.connect(str(self.db_path)) as conn:
            conn.row_factory = sqlite3.Row
            rows = conn.execute(
                "SELECT category, subject, value, confidence FROM facts WHERE user_id=? AND confidence>=?",
                (user_id, min_confidence),
            ).fetchall()
        return [{"category": r["category"], "subject": r["subject"], "value": r["value"], "confidence": r["confidence"]} for r in rows]

    def search_facts(self, user_id: str, query: str, category: str | None = None, limit: int = 10) -> list[dict]:
        with sqlite3.connect(str(self.db_path)) as conn:
            conn.row_factory = sqlite3.Row
            if category:
                rows = conn.execute(
                    "SELECT category, subject, value, confidence FROM facts WHERE user_id=? AND category=? AND (subject LIKE ? OR value LIKE ?) LIMIT ?",
                    (user_id, category, f"%{query}%", f"%{query}%", limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT category, subject, value, confidence FROM facts WHERE user_id=? AND (subject LIKE ? OR value LIKE ?) LIMIT ?",
                    (user_id, f"%{query}%", f"%{query}%", limit),
                ).fetchall()
        return [{"category": r["category"], "subject": r["subject"], "value": r["value"], "confidence": r["confidence"]} for r in rows]

    def delete_fact(self, user_id: str, subject: str) -> bool:
        with sqlite3.connect(str(self.db_path)) as conn:
            cur = conn.execute(
                "DELETE FROM facts WHERE user_id=? AND subject=?",
                (user_id, subject),
            )
        return cur.rowcount > 0

    # ── Preferences ──
    def set_preference(self, user_id: str, key: str, value: str):
        with sqlite3.connect(str(self.db_path)) as conn:
            conn.execute(
                "INSERT OR REPLACE INTO preferences (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)",
                (user_id, key, value, datetime.now(timezone.utc).isoformat()),
            )

    def get_preference(self, user_id: str, key: str) -> str | None:
        with sqlite3.connect(str(self.db_path)) as conn:
            row = conn.execute(
                "SELECT value FROM preferences WHERE user_id=? AND key=?",
                (user_id, key),
            ).fetchone()
        return row[0] if row else None

    def get_stats(self, user_id: str) -> dict:
        with sqlite3.connect(str(self.db_path)) as conn:
            conn.row_factory = sqlite3.Row
            facts_count = conn.execute("SELECT COUNT(*) FROM facts WHERE user_id=?", (user_id,)).fetchone()[0]
            conv_count = conn.execute("SELECT COUNT(*) FROM conversations WHERE user_id=?", (user_id,)).fetchone()[0]
            task_count = conn.execute("SELECT COUNT(*) FROM task_history WHERE user_id=?", (user_id,)).fetchone()[0]
        return {
            "facts": {"total_facts": facts_count},
            "conversations": {"total_messages": conv_count},
            "tasks": {"total_tasks": task_count},
        }

    # ── Task history ──
    def add_task_record(self, user_id: str, command: str, status: str, result: str | None = None):
        with sqlite3.connect(str(self.db_path)) as conn:
            conn.execute(
                "INSERT INTO task_history (user_id, command, status, result, timestamp) VALUES (?, ?, ?, ?, ?)",
                (user_id, command, status, result, datetime.now(timezone.utc).isoformat()),
            )

    def get_task_history(self, user_id: str, limit: int = 20) -> list[dict]:
        with sqlite3.connect(str(self.db_path)) as conn:
            conn.row_factory = sqlite3.Row
            rows = conn.execute(
                "SELECT command, status, result, timestamp FROM task_history WHERE user_id=? ORDER BY id DESC LIMIT ?",
                (user_id, limit),
            ).fetchall()
        return [{"command": r["command"], "status": r["status"], "result": r["result"], "timestamp": r["timestamp"]} for r in rows]
