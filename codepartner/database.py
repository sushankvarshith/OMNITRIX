"""
Multi-tenant SQLite WAL database store for CODEPARTNER.
Strict user_id scoping on projects, sessions, messages, checkpoints, approvals, BYOK keys, and usage metering.
"""
from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from codepartner.config import (
    DEFAULT_DAILY_REQUESTS,
    DEFAULT_MONTHLY_SPEND_USD,
    DEFAULT_MONTHLY_TOKENS,
    SQLITE_PATH,
)
from codepartner.security import decrypt_secret, encrypt_secret, mask_key_hint


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


SCHEMA_SQL = """
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;

CREATE TABLE IF NOT EXISTS cp_preferences (
    user_id TEXT PRIMARY KEY,
    activated INTEGER NOT NULL DEFAULT 1,
    default_mode TEXT NOT NULL DEFAULT 'agent',
    default_model TEXT NOT NULL DEFAULT 'gemini/gemini-3.5-flash-lite',
    learning_hints INTEGER NOT NULL DEFAULT 1,
    permission_policy TEXT NOT NULL DEFAULT 'ask_sensitive',
    last_project_id TEXT DEFAULT '',
    last_session_id TEXT DEFAULT '',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cp_projects (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'python',
    framework TEXT NOT NULL DEFAULT '',
    workspace_path TEXT NOT NULL,
    git_remote TEXT NOT NULL DEFAULT '',
    git_branch TEXT NOT NULL DEFAULT 'main',
    status TEXT NOT NULL DEFAULT 'ready',
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cp_projects_user ON cp_projects(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS cp_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    project_id TEXT DEFAULT '',
    title TEXT NOT NULL DEFAULT 'New session',
    mode TEXT NOT NULL DEFAULT 'agent',
    model_id TEXT NOT NULL DEFAULT 'gemini/gemini-3.5-flash-lite',
    workspace_kind TEXT NOT NULL DEFAULT 'quick',
    opencode_session_id TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'idle',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cp_sessions_user ON cp_sessions(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS cp_messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    attachments_json TEXT NOT NULL DEFAULT '[]',
    model_id TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL DEFAULT '',
    tokens_in INTEGER NOT NULL DEFAULT 0,
    tokens_out INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cp_messages_session ON cp_messages(session_id, created_at ASC);

CREATE TABLE IF NOT EXISTS cp_tool_events (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    message_id TEXT DEFAULT '',
    tool_name TEXT NOT NULL,
    status TEXT NOT NULL,
    args_json TEXT NOT NULL DEFAULT '{}',
    output_text TEXT NOT NULL DEFAULT '',
    error_text TEXT NOT NULL DEFAULT '',
    duration_ms INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cp_tools_session ON cp_tool_events(session_id, created_at ASC);

CREATE TABLE IF NOT EXISTS cp_approvals (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    project_id TEXT NOT NULL DEFAULT '',
    action_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    resolved_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS cp_checkpoints (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    session_id TEXT NOT NULL DEFAULT '',
    label TEXT NOT NULL,
    snapshot_dir TEXT NOT NULL,
    summary_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cp_provider_keys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    encrypted_key TEXT NOT NULL,
    key_hint TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, provider)
);

CREATE TABLE IF NOT EXISTS cp_usage_ledger (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    session_id TEXT NOT NULL DEFAULT '',
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    tokens_in INTEGER NOT NULL DEFAULT 0,
    tokens_out INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL NOT NULL DEFAULT 0.0,
    exec_seconds REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cp_usage_user ON cp_usage_ledger(user_id, created_at DESC);
"""


class CodePartnerDB:
    def __init__(self, db_path: Path | str = SQLITE_PATH) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.executescript(SCHEMA_SQL)
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    # ── Preferences ──
    def get_preferences(self, user_id: str) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute("SELECT * FROM cp_preferences WHERE user_id=?", (user_id,)).fetchone()
            if not row:
                now = utc_now()
                self._conn.execute("INSERT INTO cp_preferences (user_id, updated_at) VALUES (?,?)", (user_id, now))
                self._conn.commit()
                row = self._conn.execute("SELECT * FROM cp_preferences WHERE user_id=?", (user_id,)).fetchone()
            d = dict(row)
            d["activated"] = bool(d["activated"])
            d["learning_hints"] = bool(d["learning_hints"])
            return d

    def update_preferences(self, user_id: str, patch: dict[str, Any]) -> dict[str, Any]:
        self.get_preferences(user_id)
        allowed = {"activated", "default_mode", "default_model", "learning_hints", "permission_policy", "last_project_id", "last_session_id"}
        cols, vals = [], []
        for k, v in patch.items():
            if k in allowed and v is not None:
                cols.append(f"{k}=?")
                vals.append(int(bool(v)) if k in {"activated", "learning_hints"} else v)
        if cols:
            cols.append("updated_at=?")
            vals.extend([utc_now(), user_id])
            with self._lock:
                self._conn.execute(f"UPDATE cp_preferences SET {','.join(cols)} WHERE user_id=?", vals)
                self._conn.commit()
        return self.get_preferences(user_id)

    # ── Projects ──
    def create_project(
        self,
        *,
        user_id: str,
        name: str,
        workspace_path: str,
        description: str = "",
        language: str = "python",
        framework: str = "",
        git_remote: str = "",
        git_branch: str = "main",
        project_id: str | None = None,
    ) -> dict[str, Any]:
        pid = project_id or f"prj-{uuid.uuid4().hex[:10]}"
        now = utc_now()
        with self._lock:
            self._conn.execute(
                """INSERT INTO cp_projects
                   (id, user_id, name, description, language, framework, workspace_path, git_remote, git_branch, status, archived, created_at, updated_at)
                   VALUES (?,?,?,?,?,?,?,?,?,'ready',0,?,?)""",
                (pid, user_id, name[:120], description[:1000], language[:40], framework[:60], workspace_path, git_remote[:500], git_branch[:100], now, now),
            )
            self._conn.commit()
        return self.get_project(user_id, pid)  # type: ignore

    def get_project(self, user_id: str, project_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM cp_projects WHERE id=? AND user_id=?", (project_id, user_id)).fetchone()
            if not row:
                return None
            d = dict(row)
            d["archived"] = bool(d["archived"])
            return d

    def list_projects(self, user_id: str, include_archived: bool = False) -> list[dict[str, Any]]:
        q = "SELECT * FROM cp_projects WHERE user_id=?" + ("" if include_archived else " AND archived=0") + " ORDER BY updated_at DESC"
        with self._lock:
            rows = self._conn.execute(q, (user_id,)).fetchall()
            return [{**dict(r), "archived": bool(r["archived"])} for r in rows]

    def update_project(self, user_id: str, project_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        allowed = {"name", "description", "language", "framework", "git_remote", "git_branch", "status", "archived"}
        cols, vals = [], []
        for k, v in patch.items():
            if k in allowed and v is not None:
                cols.append(f"{k}=?")
                vals.append(int(bool(v)) if k == "archived" else v)
        if not cols:
            return self.get_project(user_id, project_id)
        cols.append("updated_at=?")
        vals.extend([utc_now(), project_id, user_id])
        with self._lock:
            self._conn.execute(f"UPDATE cp_projects SET {','.join(cols)} WHERE id=? AND user_id=?", vals)
            self._conn.commit()
        return self.get_project(user_id, project_id)

    def delete_project(self, user_id: str, project_id: str) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM cp_projects WHERE id=? AND user_id=?", (project_id, user_id))
            self._conn.execute("DELETE FROM cp_checkpoints WHERE project_id=? AND user_id=?", (project_id, user_id))
            self._conn.commit()
            return cur.rowcount > 0

    # ── Sessions & Messages ──
    def create_session(
        self,
        *,
        user_id: str,
        project_id: str = "",
        title: str = "New coding session",
        mode: str = "agent",
        model_id: str = "gemini/gemini-3.5-flash-lite",
        workspace_kind: str = "quick",
        opencode_session_id: str = "",
    ) -> dict[str, Any]:
        sid = f"ses-{uuid.uuid4().hex[:10]}"
        now = utc_now()
        with self._lock:
            self._conn.execute(
                """INSERT INTO cp_sessions
                   (id, user_id, project_id, title, mode, model_id, workspace_kind, opencode_session_id, status, created_at, updated_at)
                   VALUES (?,?,?,?,?,?,?,?,'idle',?,?)""",
                (sid, user_id, project_id, title[:140], mode, model_id, workspace_kind, opencode_session_id, now, now),
            )
            self._conn.commit()
        return self.get_session(user_id, sid)  # type: ignore

    def get_session(self, user_id: str, session_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM cp_sessions WHERE id=? AND user_id=?", (session_id, user_id)).fetchone()
            return dict(row) if row else None

    def list_sessions(self, user_id: str, project_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if project_id:
                rows = self._conn.execute(
                    "SELECT * FROM cp_sessions WHERE user_id=? AND project_id=? ORDER BY updated_at DESC LIMIT 60",
                    (user_id, project_id),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM cp_sessions WHERE user_id=? ORDER BY updated_at DESC LIMIT 60",
                    (user_id,),
                ).fetchall()
            return [dict(r) for r in rows]

    def update_session(self, user_id: str, session_id: str, patch: dict[str, Any] | None = None, **kwargs: Any) -> dict[str, Any] | None:
        merged = {**(patch or {}), **kwargs}
        allowed = {"project_id", "title", "mode", "model_id", "workspace_kind", "opencode_session_id", "status"}
        cols, vals = [], []
        for k, v in merged.items():
            if k in allowed and v is not None:
                cols.append(f"{k}=?")
                vals.append(v)
        if not cols:
            return self.get_session(user_id, session_id)
        cols.append("updated_at=?")
        vals.extend([utc_now(), session_id, user_id])
        with self._lock:
            self._conn.execute(f"UPDATE cp_sessions SET {','.join(cols)} WHERE id=? AND user_id=?", vals)
            self._conn.commit()
        return self.get_session(user_id, session_id)

    def add_message(
        self,
        *,
        session_id: str,
        user_id: str,
        role: str,
        content: str,
        attachments: list[dict[str, Any]] | None = None,
        model_id: str = "",
        mode: str = "",
        tokens_in: int = 0,
        tokens_out: int = 0,
        cost_usd: float = 0.0,
    ) -> dict[str, Any]:
        mid = f"msg-{uuid.uuid4().hex[:10]}"
        now = utc_now()
        with self._lock:
            self._conn.execute(
                """INSERT INTO cp_messages
                   (id, session_id, user_id, role, content, attachments_json, model_id, mode, tokens_in, tokens_out, cost_usd, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                (mid, session_id, user_id, role, content, json.dumps(attachments or []), model_id, mode, tokens_in, tokens_out, cost_usd, now),
            )
            self._conn.execute("UPDATE cp_sessions SET updated_at=? WHERE id=? AND user_id=?", (now, session_id, user_id))
            self._conn.commit()
        return {
            "id": mid,
            "session_id": session_id,
            "role": role,
            "content": content,
            "attachments": attachments or [],
            "model_id": model_id,
            "mode": mode,
            "tokens_in": tokens_in,
            "tokens_out": tokens_out,
            "cost_usd": cost_usd,
            "created_at": now,
        }

    def list_messages(self, user_id: str, session_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM cp_messages WHERE session_id=? AND user_id=? ORDER BY created_at ASC",
                (session_id, user_id),
            ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["attachments"] = json.loads(d.pop("attachments_json", "[]") or "[]")
                out.append(d)
            return out

    def record_tool_event(
        self,
        *,
        session_id: str,
        user_id: str,
        tool_name: str,
        status: str,
        args: dict[str, Any] | None = None,
        output_text: str = "",
        error_text: str = "",
        duration_ms: int = 0,
        message_id: str = "",
    ) -> dict[str, Any]:
        tid = f"tl-{uuid.uuid4().hex[:10]}"
        now = utc_now()
        with self._lock:
            self._conn.execute(
                """INSERT INTO cp_tool_events
                   (id, session_id, user_id, message_id, tool_name, status, args_json, output_text, error_text, duration_ms, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                (tid, session_id, user_id, message_id, tool_name, status, json.dumps(args or {}), output_text[:16000], error_text[:4000], duration_ms, now),
            )
            self._conn.commit()
        return {
            "id": tid,
            "session_id": session_id,
            "tool_name": tool_name,
            "status": status,
            "args": args or {},
            "output_text": output_text[:4000],
            "error_text": error_text[:1000],
            "duration_ms": duration_ms,
            "created_at": now,
        }

    def list_tool_events(self, user_id: str, session_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM cp_tool_events WHERE session_id=? AND user_id=? ORDER BY created_at ASC LIMIT 200",
                (session_id, user_id),
            ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["args"] = json.loads(d.pop("args_json", "{}") or "{}")
                out.append(d)
            return out

    # ── Approvals ──
    def create_approval(
        self,
        *,
        session_id: str,
        user_id: str,
        project_id: str,
        action_type: str,
        summary: str,
        details: dict[str, Any],
    ) -> dict[str, Any]:
        aid = f"apr-{uuid.uuid4().hex[:10]}"
        now = utc_now()
        with self._lock:
            self._conn.execute(
                """INSERT INTO cp_approvals
                   (id, session_id, user_id, project_id, action_type, summary, details_json, status, created_at)
                   VALUES (?,?,?,?,?,?,?,'pending',?)""",
                (aid, session_id, user_id, project_id, action_type, summary[:400], json.dumps(details), now),
            )
            self._conn.commit()
        return {
            "id": aid,
            "session_id": session_id,
            "project_id": project_id,
            "action_type": action_type,
            "summary": summary,
            "details": details,
            "status": "pending",
            "created_at": now,
        }

    def resolve_approval(self, user_id: str, approval_id: str, approved: bool) -> dict[str, Any] | None:
        status = "approved" if approved else "rejected"
        now = utc_now()
        with self._lock:
            self._conn.execute(
                "UPDATE cp_approvals SET status=?, resolved_at=? WHERE id=? AND user_id=? AND status='pending'",
                (status, now, approval_id, user_id),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM cp_approvals WHERE id=? AND user_id=?", (approval_id, user_id)).fetchone()
            if not row:
                return None
            d = dict(row)
            d["details"] = json.loads(d.pop("details_json", "{}") or "{}")
            return d

    def get_approval(self, user_id: str, approval_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM cp_approvals WHERE id=? AND user_id=?", (approval_id, user_id)).fetchone()
            if not row:
                return None
            d = dict(row)
            d["details"] = json.loads(d.pop("details_json", "{}") or "{}")
            return d

    def list_approvals(self, user_id: str, session_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if session_id:
                rows = self._conn.execute("SELECT * FROM cp_approvals WHERE user_id=? AND session_id=? ORDER BY created_at DESC", (user_id, session_id)).fetchall()
            else:
                rows = self._conn.execute("SELECT * FROM cp_approvals WHERE user_id=? ORDER BY created_at DESC LIMIT 50", (user_id,)).fetchall()
            return [{**dict(r), "details": json.loads(r["details_json"] or "{}")} for r in rows]

    # ── Checkpoints ──
    def save_checkpoint(
        self,
        *,
        project_id: str,
        user_id: str,
        session_id: str,
        label: str,
        snapshot_dir: str,
        summary: dict[str, Any],
    ) -> dict[str, Any]:
        cid = f"chk-{uuid.uuid4().hex[:10]}"
        now = utc_now()
        with self._lock:
            self._conn.execute(
                """INSERT INTO cp_checkpoints (id, project_id, user_id, session_id, label, snapshot_dir, summary_json, created_at)
                   VALUES (?,?,?,?,?,?,?,?)""",
                (cid, project_id, user_id, session_id, label[:160], snapshot_dir, json.dumps(summary), now),
            )
            self._conn.commit()
        return {"id": cid, "project_id": project_id, "session_id": session_id, "label": label, "snapshot_dir": snapshot_dir, "summary": summary, "created_at": now}

    def get_checkpoint(self, user_id: str, checkpoint_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM cp_checkpoints WHERE id=? AND user_id=?", (checkpoint_id, user_id)).fetchone()
            if not row:
                return None
            d = dict(row)
            d["summary"] = json.loads(d.pop("summary_json", "{}") or "{}")
            return d

    def list_checkpoints(self, user_id: str, project_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, project_id, session_id, label, summary_json, created_at FROM cp_checkpoints WHERE project_id=? AND user_id=? ORDER BY created_at DESC LIMIT 40",
                (project_id, user_id),
            ).fetchall()
            return [{**dict(r), "summary": json.loads(r["summary_json"] or "{}")} for r in rows]

    # ── Provider Keys (Encrypted Server-Side Vault) ──
    def upsert_provider_key(self, user_id: str, provider: str, secret_key: str) -> dict[str, Any]:
        prov = provider.lower().strip()
        enc = encrypt_secret(secret_key.strip())
        hint = mask_key_hint(secret_key)
        now = utc_now()
        with self._lock:
            existing = self._conn.execute("SELECT id FROM cp_provider_keys WHERE user_id=? AND provider=?", (user_id, prov)).fetchone()
            if existing:
                self._conn.execute(
                    "UPDATE cp_provider_keys SET encrypted_key=?, key_hint=?, enabled=1, updated_at=? WHERE id=? AND user_id=?",
                    (enc, hint, now, existing["id"], user_id),
                )
            else:
                self._conn.execute(
                    "INSERT INTO cp_provider_keys (id, user_id, provider, encrypted_key, key_hint, enabled, updated_at) VALUES (?,?,?,?,?,1,?)",
                    (f"cpk-{uuid.uuid4().hex[:10]}", user_id, prov, enc, hint, now),
                )
            self._conn.commit()
        return {"provider": prov, "key_hint": hint, "enabled": True, "updated_at": now}

    def list_provider_keys(self, user_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, provider, key_hint, enabled, updated_at FROM cp_provider_keys WHERE user_id=? ORDER BY provider ASC",
                (user_id,),
            ).fetchall()
            return [{**dict(r), "enabled": bool(r["enabled"])} for r in rows]

    def get_decrypted_provider_key(self, user_id: str, provider: str) -> str | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT encrypted_key FROM cp_provider_keys WHERE user_id=? AND provider=? AND enabled=1",
                (user_id, provider.lower().strip()),
            ).fetchone()
            if not row:
                return None
            try:
                return decrypt_secret(row["encrypted_key"])
            except Exception:
                return None

    def delete_provider_key(self, user_id: str, provider: str) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM cp_provider_keys WHERE user_id=? AND provider=?", (user_id, provider.lower().strip()))
            self._conn.commit()
            return cur.rowcount > 0

    # ── Quotas & Usage Metering ──
    def record_usage(
        self,
        *,
        user_id: str,
        session_id: str,
        provider: str,
        model: str,
        tokens_in: int,
        tokens_out: int,
        cost_usd: float,
        exec_seconds: float = 0.0,
    ) -> None:
        with self._lock:
            self._conn.execute(
                """INSERT INTO cp_usage_ledger
                   (id, user_id, session_id, provider, model, tokens_in, tokens_out, cost_usd, exec_seconds, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?)""",
                (f"usg-{uuid.uuid4().hex[:10]}", user_id, session_id, provider, model, tokens_in, tokens_out, cost_usd, exec_seconds, utc_now()),
            )
            self._conn.commit()

    def get_usage_summary(self, user_id: str) -> dict[str, Any]:
        day_ago = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        month_ago = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
        with self._lock:
            daily_reqs = int(self._conn.execute("SELECT COUNT(*) FROM cp_usage_ledger WHERE user_id=? AND created_at>=?", (user_id, day_ago)).fetchone()[0])
            row = self._conn.execute(
                "SELECT COALESCE(SUM(tokens_in),0), COALESCE(SUM(tokens_out),0), COALESCE(SUM(cost_usd),0.0), COALESCE(SUM(exec_seconds),0.0) FROM cp_usage_ledger WHERE user_id=? AND created_at>=?",
                (user_id, month_ago),
            ).fetchone()
            tokens_in, tokens_out, cost_usd, exec_sec = int(row[0]), int(row[1]), float(row[2]), float(row[3])
            return {
                "daily_requests": daily_reqs,
                "daily_requests_limit": DEFAULT_DAILY_REQUESTS,
                "monthly_tokens": tokens_in + tokens_out,
                "monthly_tokens_limit": DEFAULT_MONTHLY_TOKENS,
                "monthly_spend_usd": round(cost_usd, 4),
                "monthly_spend_limit_usd": DEFAULT_MONTHLY_SPEND_USD,
                "exec_seconds": round(exec_sec, 2),
                "credits_remaining_usd": round(max(0.0, DEFAULT_MONTHLY_SPEND_USD - cost_usd), 4),
            }

    def check_quota(self, user_id: str, using_byok: bool) -> tuple[bool, str]:
        if using_byok:
            return True, ""
        u = self.get_usage_summary(user_id)
        if u["daily_requests"] >= u["daily_requests_limit"]:
            return False, f"Daily platform request quota reached ({u['daily_requests']}/{u['daily_requests_limit']}). Connect a BYOK provider key or retry tomorrow."
        if u["monthly_tokens"] >= u["monthly_tokens_limit"]:
            return False, f"Monthly platform token quota reached ({u['monthly_tokens']}/{u['monthly_tokens_limit']}). Connect a BYOK provider key."
        if u["monthly_spend_usd"] >= u["monthly_spend_limit_usd"]:
            return False, f"Monthly platform credit limit reached (${u['monthly_spend_usd']}/${u['monthly_spend_limit_usd']})."
        return True, ""
