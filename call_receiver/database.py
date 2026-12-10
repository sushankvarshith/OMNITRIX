"""
Multi-tenant SQLite WAL database store for AI Call Receiver.
Portable schema in migrations/001_init.sql aligns with PostgreSQL deployments.
"""
from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from call_receiver.config import (
    CALL_RECEIVER_HOME,
    DEFAULT_DAILY_CALLS,
    DEFAULT_MAX_CONCURRENT,
    DEFAULT_MONTHLY_MINUTES,
    DEFAULT_MONTHLY_SPEND_USD,
    RETENTION_DAYS_DEFAULT,
    SQLITE_PATH,
)
from call_receiver.services.permissions import decrypt_secret, encrypt_secret, mask_key_hint


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class CallReceiverDatabase:
    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = db_path or SQLITE_PATH
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL;")
        self._conn.execute("PRAGMA busy_timeout=5000;")
        self._migrate()

    def _migrate(self) -> None:
        mig_dir = CALL_RECEIVER_HOME / "migrations"
        with self._lock:
            self._conn.execute(
                "CREATE TABLE IF NOT EXISTS _schema_migrations (filename TEXT PRIMARY KEY, applied_at TEXT NOT NULL)"
            )
            applied = {
                r["filename"]
                for r in self._conn.execute("SELECT filename FROM _schema_migrations").fetchall()
            }
            for sql_path in sorted(mig_dir.glob("*.sql")):
                fname = sql_path.name
                if fname in applied:
                    continue
                sql_text = sql_path.read_text(encoding="utf-8")
                try:
                    self._conn.executescript(sql_text)
                except sqlite3.OperationalError as exc:
                    if "duplicate column name" not in str(exc).lower():
                        raise
                    for stmt in sql_text.split(";"):
                        s = stmt.strip()
                        if not s:
                            continue
                        try:
                            self._conn.execute(s)
                        except sqlite3.OperationalError as st_exc:
                            if "duplicate column name" not in str(st_exc).lower():
                                raise
                self._conn.execute(
                    "INSERT OR IGNORE INTO _schema_migrations (filename, applied_at) VALUES (?, ?)",
                    (fname, utc_now()),
                )
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    # ── Settings ──
    def get_settings(self, user_id: str, owner_name_hint: str = "Owner") -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute("SELECT * FROM agent_settings WHERE user_id = ?", (user_id,)).fetchone()
            if row:
                return self._row_to_settings(row)
            now = utc_now()
            default_greeting = (
                f"Hello, I'm {owner_name_hint}'s AI assistant. They're unavailable right now. How can I help?"
            )
            self._conn.execute(
                """
                INSERT INTO agent_settings (
                    user_id, enabled, activation_mode, owner_name, greeting, persona,
                    custom_instructions, primary_language, auto_detect_language, voice_id,
                    schedule_timezone, schedule_start, schedule_end, recording_consent_required,
                    allow_recording, allow_transcript, allow_transfer, transfer_number,
                    retention_days, notify_in_app, notify_webhook, notify_webhook_url,
                    auto_summary, updated_at
                ) VALUES (?, 0, 'manual', ?, ?, 'assistant', '', 'en', 1, 'male-calm',
                          'Asia/Kolkata', '09:00', '21:00', 1, 0, 1, 0, '', ?, 1, 0, '', 1, ?)
                """,
                (user_id, owner_name_hint, default_greeting, RETENTION_DAYS_DEFAULT, now),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM agent_settings WHERE user_id = ?", (user_id,)).fetchone()
            return self._row_to_settings(row)

    @staticmethod
    def _row_to_settings(row: sqlite3.Row) -> dict[str, Any]:
        d = dict(row)
        for bcol in (
            "enabled",
            "auto_detect_language",
            "recording_consent_required",
            "allow_recording",
            "allow_transcript",
            "allow_transfer",
            "notify_in_app",
            "notify_webhook",
            "auto_summary",
            "owner_available",
        ):
            d[bcol] = bool(d.get(bcol))
        return d

    def update_settings(self, user_id: str, patch: dict[str, Any]) -> dict[str, Any]:
        current = self.get_settings(user_id)
        allowed_fields = {
            "enabled",
            "activation_mode",
            "owner_name",
            "greeting",
            "persona",
            "custom_instructions",
            "primary_language",
            "auto_detect_language",
            "voice_id",
            "schedule_timezone",
            "schedule_start",
            "schedule_end",
            "recording_consent_required",
            "allow_recording",
            "allow_transcript",
            "allow_transfer",
            "transfer_number",
            "retention_days",
            "notify_in_app",
            "notify_webhook",
            "notify_webhook_url",
            "auto_summary",
            "conversation_tone",
            "owner_available",
            "urgent_handling",
            "spam_handling",
            "business_personal_mode",
            "callback_preference",
            "summary_detail_level",
        }
        merged = {**current}
        for k, v in patch.items():
            if k in allowed_fields and v is not None:
                merged[k] = v
        merged["updated_at"] = utc_now()
        with self._lock:
            self._conn.execute(
                """
                UPDATE agent_settings SET
                    enabled=?, activation_mode=?, owner_name=?, greeting=?, persona=?,
                    custom_instructions=?, primary_language=?, auto_detect_language=?, voice_id=?,
                    schedule_timezone=?, schedule_start=?, schedule_end=?,
                    recording_consent_required=?, allow_recording=?, allow_transcript=?,
                    allow_transfer=?, transfer_number=?, retention_days=?,
                    notify_in_app=?, notify_webhook=?, notify_webhook_url=?,
                    auto_summary=?, conversation_tone=?, owner_available=?,
                    urgent_handling=?, spam_handling=?, business_personal_mode=?,
                    callback_preference=?, summary_detail_level=?, updated_at=?
                WHERE user_id=?
                """,
                (
                    int(bool(merged["enabled"])),
                    merged["activation_mode"],
                    merged["owner_name"],
                    merged["greeting"],
                    merged["persona"],
                    merged["custom_instructions"],
                    merged["primary_language"],
                    int(bool(merged["auto_detect_language"])),
                    merged["voice_id"],
                    merged["schedule_timezone"],
                    merged["schedule_start"],
                    merged["schedule_end"],
                    int(bool(merged["recording_consent_required"])),
                    int(bool(merged["allow_recording"])),
                    int(bool(merged["allow_transcript"])),
                    int(bool(merged["allow_transfer"])),
                    merged["transfer_number"],
                    int(merged["retention_days"]),
                    int(bool(merged["notify_in_app"])),
                    int(bool(merged["notify_webhook"])),
                    merged["notify_webhook_url"],
                    int(bool(merged["auto_summary"])),
                    merged.get("conversation_tone", "calm_professional"),
                    int(bool(merged.get("owner_available", False))),
                    merged.get("urgent_handling", "notify_immediately"),
                    merged.get("spam_handling", "screen_and_log"),
                    merged.get("business_personal_mode", "balanced"),
                    merged.get("callback_preference", "ask_preferred_time"),
                    merged.get("summary_detail_level", "detailed"),
                    merged["updated_at"],
                    user_id,
                ),
            )
            self._conn.commit()
        return self.get_settings(user_id)

    # ── Telephony Number Routing ──
    def upsert_route(self, user_id: str, phone_number: str, provider: str = "plivo", label: str = "Primary Line") -> dict[str, Any]:
        clean_num = "".join(c for c in phone_number if c.isdigit() or c == "+")
        now = utc_now()
        with self._lock:
            existing = self._conn.execute("SELECT * FROM telephony_routes WHERE phone_number = ?", (clean_num,)).fetchone()
            if existing:
                if existing["user_id"] != user_id:
                    raise PermissionError("Phone number is routed to a different account.")
                self._conn.execute(
                    "UPDATE telephony_routes SET provider=?, label=?, active=1 WHERE id=?",
                    (provider, label, existing["id"]),
                )
                self._conn.commit()
                return dict(self._conn.execute("SELECT * FROM telephony_routes WHERE id=?", (existing["id"],)).fetchone())
            rid = f"rte-{uuid.uuid4().hex[:10]}"
            self._conn.execute(
                "INSERT INTO telephony_routes (id, user_id, provider, phone_number, label, active, created_at) VALUES (?,?,?,?,?,1,?)",
                (rid, user_id, provider, clean_num, label, now),
            )
            self._conn.commit()
            return dict(self._conn.execute("SELECT * FROM telephony_routes WHERE id=?", (rid,)).fetchone())

    def list_routes(self, user_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM telephony_routes WHERE user_id = ? ORDER BY created_at DESC", (user_id,)).fetchall()
            return [{**dict(r), "active": bool(r["active"])} for r in rows]

    def resolve_route_by_number(self, phone_number: str) -> dict[str, Any] | None:
        clean_num = "".join(c for c in (phone_number or "") if c.isdigit() or c == "+")
        if not clean_num:
            return None
        candidates = {clean_num}
        digits = clean_num.lstrip("+")
        if digits.startswith("0") and len(digits) == 11:
            ten = digits[1:]
            candidates.update({ten, f"+91{ten}", f"91{ten}"})
        elif digits.startswith("91") and len(digits) == 12:
            ten = digits[2:]
            candidates.update({ten, f"0{ten}", f"+91{ten}", digits})
        elif len(digits) == 10 and not clean_num.startswith("+"):
            candidates.update({f"0{digits}", f"+91{digits}", f"91{digits}"})

        placeholders = ",".join("?" for _ in candidates)
        with self._lock:
            rows = self._conn.execute(
                f"SELECT * FROM telephony_routes WHERE phone_number IN ({placeholders}) AND active = 1",
                tuple(candidates),
            ).fetchall()
            # Reject ambiguous or shared assignments rather than misrouting to a wrong tenant
            if len(rows) != 1:
                return None
            return dict(rows[0])

    # ── Calls & Turns ──
    def create_or_get_call(
        self,
        *,
        user_id: str,
        provider: str,
        provider_call_id: str | None,
        caller_number: str,
        is_test: bool = False,
        state: str = "RINGING",
        language: str = "en",
        call_source: str | None = None,
        forwarded_from: str = "",
    ) -> tuple[dict[str, Any], bool]:
        with self._lock:
            if provider_call_id:
                existing = self._conn.execute(
                    "SELECT * FROM calls WHERE provider = ? AND provider_call_id = ?",
                    (provider, provider_call_id),
                ).fetchone()
                if existing:
                    if existing["user_id"] != user_id:
                        raise PermissionError("Provider call belongs to another tenant.")
                    return self._row_to_call(existing), False
            call_id = f"call-{uuid.uuid4().hex[:12]}"
            now = utc_now()
            resolved_source = call_source or ("simulated" if is_test else ("forwarded_live" if forwarded_from else "direct_trial"))
            self._conn.execute(
                """
                INSERT INTO calls (
                    call_id, user_id, provider, provider_call_id, is_test, state,
                    outcome, caller_number, identity_verified, language, category,
                    priority, consent_status, started_at, duration_seconds, finalized,
                    call_source, forwarded_from
                ) VALUES (?, ?, ?, ?, ?, ?, 'in_progress', ?, 0, ?, 'general', 'medium', 'pending', ?, 0, 0, ?, ?)
                """,
                (call_id, user_id, provider, provider_call_id, int(is_test), state, caller_number, language, now, resolved_source, forwarded_from),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM calls WHERE call_id = ?", (call_id,)).fetchone()
            return self._row_to_call(row), True

    @staticmethod
    def _row_to_call(row: sqlite3.Row) -> dict[str, Any]:
        d = dict(row)
        d["is_test"] = bool(d.get("is_test"))
        d["identity_verified"] = bool(d.get("identity_verified"))
        d["finalized"] = bool(d.get("finalized"))
        return d

    def get_call(self, user_id: str, call_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM calls WHERE call_id = ? AND user_id = ?", (call_id, user_id)).fetchone()
            return self._row_to_call(row) if row else None

    def get_call_by_provider_id(self, provider: str, provider_call_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM calls WHERE provider = ? AND provider_call_id = ?",
                (provider, provider_call_id),
            ).fetchone()
            return self._row_to_call(row) if row else None

    def update_call(self, user_id: str, call_id: str, **fields: Any) -> dict[str, Any] | None:
        allowed = {
            "state",
            "outcome",
            "caller_name",
            "identity_verified",
            "organization",
            "relationship",
            "language",
            "category",
            "priority",
            "urgency_reason",
            "consent_status",
            "recording_ref",
            "ended_at",
            "duration_seconds",
            "disconnect_reason",
            "finalized",
            "call_source",
            "forwarded_from",
        }
        updates = {k: v for k, v in fields.items() if k in allowed}
        if not updates:
            return self.get_call(user_id, call_id)
        for bkey in ("identity_verified", "finalized"):
            if bkey in updates:
                updates[bkey] = int(bool(updates[bkey]))
        cols = ", ".join(f"{k}=?" for k in updates)
        vals = list(updates.values()) + [call_id, user_id]
        with self._lock:
            self._conn.execute(f"UPDATE calls SET {cols} WHERE call_id=? AND user_id=?", vals)
            self._conn.commit()
        return self.get_call(user_id, call_id)

    def add_turn(
        self,
        *,
        call_id: str,
        user_id: str,
        speaker: str,
        text: str,
        delivered: bool = True,
        interrupted: bool = False,
        language: str = "en",
    ) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute("SELECT COALESCE(MAX(seq), 0) AS m FROM call_turns WHERE call_id=?", (call_id,)).fetchone()
            seq = int(row["m"]) + 1
            turn_id = f"trn-{uuid.uuid4().hex[:10]}"
            ts = utc_now()
            self._conn.execute(
                """
                INSERT INTO call_turns (turn_id, call_id, user_id, seq, speaker, text, delivered, interrupted, language, timestamp)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (turn_id, call_id, user_id, seq, speaker, text, int(delivered), int(interrupted), language, ts),
            )
            self._conn.commit()
            return {
                "turn_id": turn_id,
                "call_id": call_id,
                "seq": seq,
                "speaker": speaker,
                "text": text,
                "delivered": delivered,
                "interrupted": interrupted,
                "language": language,
                "timestamp": ts,
            }

    def update_turn_delivery(self, user_id: str, turn_id: str, *, text: str | None = None, delivered: bool, interrupted: bool) -> None:
        with self._lock:
            if text is not None:
                self._conn.execute(
                    "UPDATE call_turns SET text=?, delivered=?, interrupted=? WHERE turn_id=? AND user_id=?",
                    (text, int(delivered), int(interrupted), turn_id, user_id),
                )
            else:
                self._conn.execute(
                    "UPDATE call_turns SET delivered=?, interrupted=? WHERE turn_id=? AND user_id=?",
                    (int(delivered), int(interrupted), turn_id, user_id),
                )
            self._conn.commit()

    def get_turns(self, user_id: str, call_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM call_turns WHERE call_id=? AND user_id=? ORDER BY seq ASC",
                (call_id, user_id),
            ).fetchall()
            return [
                {**dict(r), "delivered": bool(r["delivered"]), "interrupted": bool(r["interrupted"])}
                for r in rows
            ]

    def list_calls(
        self,
        user_id: str,
        *,
        search: str = "",
        priority: str = "",
        category: str = "",
        outcome: str = "",
        call_source: str = "",
        include_test: bool = True,
        limit: int = 50,
        offset: int = 0,
    ) -> dict[str, Any]:
        clauses = ["c.user_id = ?"]
        params: list[Any] = [user_id]
        if not include_test:
            clauses.append("c.is_test = 0")
        if priority:
            clauses.append("c.priority = ?")
            params.append(priority)
        if category:
            clauses.append("c.category = ?")
            params.append(category)
        if outcome:
            clauses.append("c.outcome = ?")
            params.append(outcome)
        if call_source:
            clauses.append("c.call_source = ?")
            params.append(call_source)
        if search:
            clauses.append("(LOWER(COALESCE(c.caller_name, '')) LIKE ? OR LOWER(c.caller_number) LIKE ? OR LOWER(COALESCE(c.organization, '')) LIKE ?)")
            q = f"%{search.lower()}%"
            params.extend([q, q, q])
        where_sql = " AND ".join(clauses)
        with self._lock:
            total = int(self._conn.execute(f"SELECT COUNT(*) FROM calls c WHERE {where_sql}", params).fetchone()[0])
            rows = self._conn.execute(
                f"""
                SELECT c.*, r.status AS report_status, r.report_json
                FROM calls c
                LEFT JOIN reports r ON r.call_id = c.call_id AND r.user_id = c.user_id
                WHERE {where_sql}
                ORDER BY c.started_at DESC
                LIMIT ? OFFSET ?
                """,
                params + [limit, offset],
            ).fetchall()
            items = []
            for r in rows:
                d = self._row_to_call(r)
                rjson = d.pop("report_json", None)
                d["quick_summary"] = ""
                d["callback_requested"] = False
                if rjson:
                    try:
                        parsed_rep = json.loads(rjson)
                        d["quick_summary"] = parsed_rep.get("quick_summary", "")
                        d["callback_requested"] = bool(parsed_rep.get("callback_requested", False))
                    except Exception:
                        pass
                items.append(d)
            return {"items": items, "total": total, "limit": limit, "offset": offset}

    def delete_call(self, user_id: str, call_id: str) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM calls WHERE call_id=? AND user_id=?", (call_id, user_id))
            self._conn.execute("DELETE FROM call_turns WHERE call_id=? AND user_id=?", (call_id, user_id))
            self._conn.execute("DELETE FROM reports WHERE call_id=? AND user_id=?", (call_id, user_id))
            self._conn.execute("DELETE FROM report_jobs WHERE call_id=? AND user_id=?", (call_id, user_id))
            self._conn.commit()
            return cur.rowcount > 0

    # ── Reports & Jobs ──
    def save_report(self, user_id: str, call_id: str, status: str, report_dict: dict[str, Any]) -> dict[str, Any]:
        now = utc_now()
        payload = json.dumps(report_dict)
        with self._lock:
            existing = self._conn.execute("SELECT report_version, owner_corrections_json FROM reports WHERE call_id=? AND user_id=?", (call_id, user_id)).fetchone()
            if existing:
                ver = int(existing["report_version"]) + 1
                self._conn.execute(
                    "UPDATE reports SET status=?, report_json=?, report_version=?, updated_at=? WHERE call_id=? AND user_id=?",
                    (status, payload, ver, now, call_id, user_id),
                )
            else:
                self._conn.execute(
                    "INSERT INTO reports (call_id, user_id, status, report_json, report_version, created_at, updated_at) VALUES (?,?,?,?,1,?,?)",
                    (call_id, user_id, status, payload, now, now),
                )
            self._conn.commit()
        return self.get_report(user_id, call_id) or {}

    def apply_report_correction(self, user_id: str, call_id: str, corrections: dict[str, Any]) -> dict[str, Any] | None:
        rep = self.get_report(user_id, call_id)
        if not rep:
            return None
        existing_corr = rep.get("owner_corrections") or []
        entry = {"corrected_at": utc_now(), "fields": corrections}
        existing_corr.append(entry)
        report_data = dict(rep["report"])
        for k in ("caller_name", "organization", "relationship", "category", "priority", "quick_summary", "detailed_summary", "callback_time"):
            if k in corrections and corrections[k] is not None:
                report_data[k] = corrections[k]
        with self._lock:
            self._conn.execute(
                "UPDATE reports SET report_json=?, owner_corrections_json=?, report_version=report_version+1, updated_at=? WHERE call_id=? AND user_id=?",
                (json.dumps(report_data), json.dumps(existing_corr), utc_now(), call_id, user_id),
            )
            if "priority" in corrections and corrections["priority"]:
                self._conn.execute("UPDATE calls SET priority=? WHERE call_id=? AND user_id=?", (corrections["priority"], call_id, user_id))
            if "category" in corrections and corrections["category"]:
                self._conn.execute("UPDATE calls SET category=? WHERE call_id=? AND user_id=?", (corrections["category"], call_id, user_id))
            if "caller_name" in corrections and corrections["caller_name"]:
                self._conn.execute("UPDATE calls SET caller_name=? WHERE call_id=? AND user_id=?", (corrections["caller_name"], call_id, user_id))
            self._conn.commit()
        return self.get_report(user_id, call_id)

    def get_report(self, user_id: str, call_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM reports WHERE call_id=? AND user_id=?", (call_id, user_id)).fetchone()
            if not row:
                return None
            return {
                "call_id": row["call_id"],
                "user_id": row["user_id"],
                "status": row["status"],
                "report": json.loads(row["report_json"]),
                "owner_corrections": json.loads(row["owner_corrections_json"]) if row["owner_corrections_json"] else [],
                "report_version": row["report_version"],
                "created_at": row["created_at"],
                "updated_at": row["updated_at"],
            }

    def enqueue_report_job(self, user_id: str, call_id: str) -> dict[str, Any]:
        now = utc_now()
        with self._lock:
            existing = self._conn.execute("SELECT * FROM report_jobs WHERE call_id=?", (call_id,)).fetchone()
            if existing:
                return dict(existing)
            jid = f"job-{uuid.uuid4().hex[:10]}"
            self._conn.execute(
                "INSERT INTO report_jobs (job_id, call_id, user_id, status, attempts, last_error, updated_at) VALUES (?,?,?,'pending',0,'',?)",
                (jid, call_id, user_id, now),
            )
            self._conn.commit()
            return dict(self._conn.execute("SELECT * FROM report_jobs WHERE job_id=?", (jid,)).fetchone())

    def update_report_job(self, call_id: str, status: str, attempts: int, last_error: str = "") -> None:
        with self._lock:
            self._conn.execute(
                "UPDATE report_jobs SET status=?, attempts=?, last_error=?, updated_at=? WHERE call_id=?",
                (status, attempts, last_error[:500], utc_now(), call_id),
            )
            self._conn.commit()

    def list_pending_report_jobs(self, limit: int = 10) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM report_jobs WHERE status IN ('pending', 'retry') AND attempts < 3 ORDER BY updated_at ASC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    # ── Contacts (Caller Memory) ──
    def upsert_contact(self, user_id: str, data: dict[str, Any]) -> dict[str, Any]:
        phone = "".join(c for c in data["phone_number"] if c.isdigit() or c == "+")
        now = utc_now()
        with self._lock:
            existing = self._conn.execute("SELECT * FROM contacts WHERE user_id=? AND phone_number=?", (user_id, phone)).fetchone()
            if existing:
                self._conn.execute(
                    "UPDATE contacts SET name=?, relationship=?, trust_level=?, preferred_language=?, notes=? WHERE id=? AND user_id=?",
                    (
                        data.get("name", existing["name"]),
                        data.get("relationship", existing["relationship"]),
                        data.get("trust_level", existing["trust_level"]),
                        data.get("preferred_language", existing["preferred_language"]),
                        data.get("notes", existing["notes"]),
                        existing["id"],
                        user_id,
                    ),
                )
                self._conn.commit()
                return dict(self._conn.execute("SELECT * FROM contacts WHERE id=?", (existing["id"],)).fetchone())
            cid = f"cnt-{uuid.uuid4().hex[:10]}"
            self._conn.execute(
                "INSERT INTO contacts (id, user_id, phone_number, name, relationship, trust_level, preferred_language, notes, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                (
                    cid,
                    user_id,
                    phone,
                    data.get("name", ""),
                    data.get("relationship", "unknown"),
                    data.get("trust_level", "standard"),
                    data.get("preferred_language", "en"),
                    data.get("notes", ""),
                    now,
                ),
            )
            self._conn.commit()
            return dict(self._conn.execute("SELECT * FROM contacts WHERE id=?", (cid,)).fetchone())

    def get_contact_by_phone(self, user_id: str, phone_number: str) -> dict[str, Any] | None:
        phone = "".join(c for c in (phone_number or "") if c.isdigit() or c == "+")
        if not phone:
            return None
        with self._lock:
            row = self._conn.execute("SELECT * FROM contacts WHERE user_id=? AND phone_number=?", (user_id, phone)).fetchone()
            return dict(row) if row else None

    def list_contacts(self, user_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM contacts WHERE user_id=? ORDER BY created_at DESC", (user_id,)).fetchall()
            return [dict(r) for r in rows]

    def delete_contact(self, user_id: str, contact_id: str) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM contacts WHERE id=? AND user_id=?", (contact_id, user_id))
            self._conn.commit()
            return cur.rowcount > 0

    # ── Knowledge Base (Owner-Approved) ──
    def create_knowledge(self, user_id: str, data: dict[str, Any]) -> dict[str, Any]:
        kid = f"kno-{uuid.uuid4().hex[:10]}"
        now = utc_now()
        with self._lock:
            self._conn.execute(
                "INSERT INTO knowledge_items (id, user_id, title, content, category, shareable, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)",
                (kid, user_id, data["title"], data["content"], data.get("category", "faq"), int(bool(data.get("shareable", True))), now, now),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM knowledge_items WHERE id=?", (kid,)).fetchone()
            return {**dict(row), "shareable": bool(row["shareable"])}

    def list_knowledge(self, user_id: str, shareable_only: bool = False) -> list[dict[str, Any]]:
        sql = "SELECT * FROM knowledge_items WHERE user_id=?"
        if shareable_only:
            sql += " AND shareable=1"
        sql += " ORDER BY updated_at DESC"
        with self._lock:
            rows = self._conn.execute(sql, (user_id,)).fetchall()
            return [{**dict(r), "shareable": bool(r["shareable"])} for r in rows]

    def delete_knowledge(self, user_id: str, item_id: str) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM knowledge_items WHERE id=? AND user_id=?", (item_id, user_id))
            self._conn.commit()
            return cur.rowcount > 0

    # ── Call Rules ──
    def create_rule(self, user_id: str, data: dict[str, Any]) -> dict[str, Any]:
        rid = f"rul-{uuid.uuid4().hex[:10]}"
        now = utc_now()
        with self._lock:
            self._conn.execute(
                "INSERT INTO call_rules (id, user_id, name, condition_type, condition_value, action, priority_override, enabled, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                (
                    rid,
                    user_id,
                    data["name"],
                    data["condition_type"],
                    data.get("condition_value", ""),
                    data.get("action", "answer"),
                    data.get("priority_override", ""),
                    int(bool(data.get("enabled", True))),
                    now,
                ),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM call_rules WHERE id=?", (rid,)).fetchone()
            return {**dict(row), "enabled": bool(row["enabled"])}

    def list_rules(self, user_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM call_rules WHERE user_id=? ORDER BY created_at DESC", (user_id,)).fetchall()
            return [{**dict(r), "enabled": bool(r["enabled"])} for r in rows]

    def delete_rule(self, user_id: str, rule_id: str) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM call_rules WHERE id=? AND user_id=?", (rule_id, user_id))
            self._conn.commit()
            return cur.rowcount > 0

    # ── Notifications & Consent Audit ──
    def record_notification(
        self, *, user_id: str, call_id: str, priority: str, channel: str, delivery_status: str, message: str, dedup_key: str
    ) -> dict[str, Any]:
        with self._lock:
            existing = self._conn.execute("SELECT * FROM notification_events WHERE dedup_key=?", (dedup_key,)).fetchone()
            if existing:
                return dict(existing)
            nid = f"ntf-{uuid.uuid4().hex[:10]}"
            now = utc_now()
            self._conn.execute(
                "INSERT INTO notification_events (id, user_id, call_id, priority, channel, delivery_status, message, dedup_key, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                (nid, user_id, call_id, priority, channel, delivery_status, message, dedup_key, now),
            )
            self._conn.commit()
            return dict(self._conn.execute("SELECT * FROM notification_events WHERE id=?", (nid,)).fetchone())

    def list_notifications(self, user_id: str, limit: int = 40) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM notification_events WHERE user_id=? ORDER BY created_at DESC LIMIT ?",
                (user_id, limit),
            ).fetchall()
            return [dict(r) for r in rows]

    def log_consent_audit(self, user_id: str, event_type: str, detail: str, call_id: str | None = None) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO consent_audit_records (id, user_id, call_id, event_type, detail, created_at) VALUES (?,?,?,?,?,?)",
                (f"aud-{uuid.uuid4().hex[:10]}", user_id, call_id, event_type, detail[:500], utc_now()),
            )
            self._conn.commit()

    def get_analytics(self, user_id: str) -> dict[str, Any]:
        with self._lock:
            total = int(self._conn.execute("SELECT COUNT(*) FROM calls WHERE user_id=?", (user_id,)).fetchone()[0])
            handled = int(
                self._conn.execute(
                    "SELECT COUNT(*) FROM calls WHERE user_id=? AND outcome IN ('completed', 'partial', 'transferred')",
                    (user_id,),
                ).fetchone()[0]
            )
            urgent = int(
                self._conn.execute(
                    "SELECT COUNT(*) FROM calls WHERE user_id=? AND priority IN ('critical', 'high')",
                    (user_id,),
                ).fetchone()[0]
            )
            spam = int(
                self._conn.execute(
                    "SELECT COUNT(*) FROM calls WHERE user_id=? AND (priority='suspected_spam' OR category='suspected_spam')",
                    (user_id,),
                ).fetchone()[0]
            )
            avg_dur = float(
                self._conn.execute(
                    "SELECT COALESCE(AVG(duration_seconds), 0) FROM calls WHERE user_id=? AND finalized=1",
                    (user_id,),
                ).fetchone()[0]
            )
            by_cat_rows = self._conn.execute(
                "SELECT category, COUNT(*) AS count FROM calls WHERE user_id=? GROUP BY category",
                (user_id,),
            ).fetchall()
            by_lang_rows = self._conn.execute(
                "SELECT language, COUNT(*) AS count FROM calls WHERE user_id=? GROUP BY language",
                (user_id,),
            ).fetchall()
            return {
                "total_calls": total,
                "handled": handled,
                "urgent": urgent,
                "spam_filtered": spam,
                "avg_duration_seconds": round(avg_dur, 1),
                "by_category": {r["category"]: r["count"] for r in by_cat_rows},
                "by_language": {r["language"]: r["count"] for r in by_lang_rows},
            }

    def purge_expired_calls(self, user_id: str, retention_days: int) -> int:
        cutoff = (datetime.now(timezone.utc) - timedelta(days=max(1, retention_days))).isoformat()
        with self._lock:
            rows = self._conn.execute(
                "SELECT call_id FROM calls WHERE user_id=? AND started_at < ?",
                (user_id, cutoff),
            ).fetchall()
            count = 0
            for r in rows:
                if self.delete_call(user_id, r["call_id"]):
                    count += 1
            if count:
                self.log_consent_audit(user_id, "retention_purge", f"Purged {count} expired calls older than {retention_days} days.")
            return count

    def delete_route(self, user_id: str, route_id: str) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM telephony_routes WHERE id=? AND user_id=?", (route_id, user_id))
            self._conn.commit()
            return cur.rowcount > 0

    # ── Multi-Tenant Quotas & Usage Metering ──
    def get_quota(self, user_id: str) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute("SELECT * FROM user_quotas WHERE user_id=?", (user_id,)).fetchone()
            if row:
                d = dict(row)
                d["billing_authorized"] = bool(d["billing_authorized"])
                return d
            now = utc_now()
            self._conn.execute(
                """
                INSERT INTO user_quotas (
                    user_id, plan_tier, monthly_call_minutes_limit, daily_calls_limit,
                    max_concurrent_calls, monthly_spend_limit_usd, rate_limit_rpm,
                    billing_authorized, updated_at
                ) VALUES (?, 'starter', ?, ?, ?, ?, 240, 0, ?)
                """,
                (user_id, DEFAULT_MONTHLY_MINUTES, DEFAULT_DAILY_CALLS, DEFAULT_MAX_CONCURRENT, DEFAULT_MONTHLY_SPEND_USD, now),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM user_quotas WHERE user_id=?", (user_id,)).fetchone()
            d = dict(row)
            d["billing_authorized"] = bool(d["billing_authorized"])
            return d

    def update_quota(self, user_id: str, patch: dict[str, Any]) -> dict[str, Any]:
        cur = self.get_quota(user_id)
        for k in ("plan_tier", "monthly_call_minutes_limit", "daily_calls_limit", "max_concurrent_calls", "monthly_spend_limit_usd", "rate_limit_rpm", "billing_authorized"):
            if k in patch and patch[k] is not None:
                cur[k] = patch[k]
        cur["updated_at"] = utc_now()
        with self._lock:
            self._conn.execute(
                """
                UPDATE user_quotas SET
                    plan_tier=?, monthly_call_minutes_limit=?, daily_calls_limit=?,
                    max_concurrent_calls=?, monthly_spend_limit_usd=?, rate_limit_rpm=?,
                    billing_authorized=?, updated_at=?
                WHERE user_id=?
                """,
                (
                    cur["plan_tier"],
                    int(cur["monthly_call_minutes_limit"]),
                    int(cur["daily_calls_limit"]),
                    int(cur["max_concurrent_calls"]),
                    float(cur["monthly_spend_limit_usd"]),
                    int(cur["rate_limit_rpm"]),
                    int(bool(cur["billing_authorized"])),
                    cur["updated_at"],
                    user_id,
                ),
            )
            self._conn.commit()
        return self.get_quota(user_id)

    def count_active_calls(self, user_id: str) -> int:
        cutoff = (datetime.now(timezone.utc) - timedelta(minutes=20)).isoformat()
        with self._lock:
            # Automatically retire abandoned un-finalized sessions older than 20 minutes
            self._conn.execute(
                "UPDATE calls SET finalized=1, state='COMPLETED', disconnect_reason=COALESCE(disconnect_reason, 'stale_timeout') WHERE user_id=? AND finalized=0 AND started_at < ?",
                (user_id, cutoff),
            )
            self._conn.commit()
            row = self._conn.execute(
                "SELECT COUNT(*) FROM calls WHERE user_id=? AND finalized=0",
                (user_id,),
            ).fetchone()
            return int(row[0])

    def record_usage_entry(
        self,
        *,
        user_id: str,
        call_id: str,
        call_seconds: int = 0,
        stt_seconds: float = 0.0,
        tts_chars: int = 0,
        llm_tokens_in: int = 0,
        llm_tokens_out: int = 0,
        number_rental_usd: float = 0.0,
        estimated_cost_usd: float = 0.0,
        cost_source: str = "estimated_rate_card",
    ) -> dict[str, Any]:
        now_dt = datetime.now(timezone.utc)
        uid = f"usg-{uuid.uuid4().hex[:10]}"
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO usage_ledger (
                    id, user_id, call_id, call_seconds, stt_seconds, tts_chars,
                    llm_tokens_in, llm_tokens_out, number_rental_usd, estimated_cost_usd,
                    cost_source, month_key, day_key, created_at
                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """,
                (
                    uid,
                    user_id,
                    call_id,
                    int(call_seconds),
                    float(stt_seconds),
                    int(tts_chars),
                    int(llm_tokens_in),
                    int(llm_tokens_out),
                    float(number_rental_usd),
                    float(estimated_cost_usd),
                    cost_source,
                    now_dt.strftime("%Y-%m"),
                    now_dt.strftime("%Y-%m-%d"),
                    now_dt.isoformat(),
                ),
            )
            self._conn.commit()
            return dict(self._conn.execute("SELECT * FROM usage_ledger WHERE id=?", (uid,)).fetchone())

    def get_usage_summary(self, user_id: str) -> dict[str, Any]:
        now_dt = datetime.now(timezone.utc)
        month_key = now_dt.strftime("%Y-%m")
        day_key = now_dt.strftime("%Y-%m-%d")
        with self._lock:
            mrow = self._conn.execute(
                """
                SELECT
                    COALESCE(SUM(call_seconds), 0) AS call_seconds,
                    COALESCE(SUM(stt_seconds), 0.0) AS stt_seconds,
                    COALESCE(SUM(tts_chars), 0) AS tts_chars,
                    COALESCE(SUM(llm_tokens_in), 0) AS llm_tokens_in,
                    COALESCE(SUM(llm_tokens_out), 0) AS llm_tokens_out,
                    COALESCE(SUM(number_rental_usd), 0.0) AS number_rental_usd,
                    COALESCE(SUM(estimated_cost_usd), 0.0) AS estimated_cost_usd
                FROM usage_ledger WHERE user_id=? AND month_key=?
                """,
                (user_id, month_key),
            ).fetchone()
            day_calls = int(
                self._conn.execute(
                    "SELECT COUNT(*) FROM calls WHERE user_id=? AND substr(started_at, 1, 10)=?",
                    (user_id, day_key),
                ).fetchone()[0]
            )
            return {
                "month_key": month_key,
                "day_key": day_key,
                "today_calls": day_calls,
                "month_call_seconds": int(mrow["call_seconds"]),
                "month_minutes": round(float(mrow["call_seconds"]) / 60.0, 2),
                "month_stt_seconds": round(float(mrow["stt_seconds"]), 1),
                "month_tts_chars": int(mrow["tts_chars"]),
                "month_llm_tokens_in": int(mrow["llm_tokens_in"]),
                "month_llm_tokens_out": int(mrow["llm_tokens_out"]),
                "month_number_rental_usd": round(float(mrow["number_rental_usd"]), 4),
                "month_estimated_cost_usd": round(float(mrow["estimated_cost_usd"]), 4),
            }

    # ── Optional Encrypted BYOK Keys (Server-Side Only) ──
    def upsert_user_api_key(self, user_id: str, provider: str, secret_key: str) -> dict[str, Any]:
        prov = provider.lower().strip()
        enc = encrypt_secret(secret_key.strip())
        hint = mask_key_hint(secret_key)
        now = utc_now()
        with self._lock:
            existing = self._conn.execute("SELECT id FROM user_api_keys WHERE user_id=? AND provider=?", (user_id, prov)).fetchone()
            if existing:
                self._conn.execute(
                    "UPDATE user_api_keys SET encrypted_key=?, key_hint=?, enabled=1, updated_at=? WHERE id=? AND user_id=?",
                    (enc, hint, now, existing["id"], user_id),
                )
            else:
                self._conn.execute(
                    "INSERT INTO user_api_keys (id, user_id, provider, encrypted_key, key_hint, enabled, updated_at) VALUES (?,?,?,?,?,1,?)",
                    (f"key-{uuid.uuid4().hex[:10]}", user_id, prov, enc, hint, now),
                )
            self._conn.commit()
            return {"provider": prov, "key_hint": hint, "enabled": True, "updated_at": now}

    def list_user_api_keys(self, user_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, provider, key_hint, enabled, updated_at FROM user_api_keys WHERE user_id=? ORDER BY provider ASC",
                (user_id,),
            ).fetchall()
            return [{**dict(r), "enabled": bool(r["enabled"])} for r in rows]

    def get_decrypted_user_api_key(self, user_id: str, provider: str) -> str | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT encrypted_key FROM user_api_keys WHERE user_id=? AND provider=? AND enabled=1",
                (user_id, provider.lower().strip()),
            ).fetchone()
            if not row:
                return None
            try:
                return decrypt_secret(row["encrypted_key"])
            except Exception:
                return None

    def delete_user_api_key(self, user_id: str, provider: str) -> bool:
        with self._lock:
            cur = self._conn.execute(
                "DELETE FROM user_api_keys WHERE user_id=? AND provider=?",
                (user_id, provider.lower().strip()),
            )
            self._conn.commit()
            return cur.rowcount > 0

    # ── Tenant Provisioning & Onboarding State ──
    def get_provisioning(self, user_id: str) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute("SELECT * FROM tenant_provisioning WHERE user_id=?", (user_id,)).fetchone()
            if row:
                return self._row_to_prov(row)
            now = utc_now()
            self._conn.execute(
                "INSERT INTO tenant_provisioning (user_id, updated_at) VALUES (?, ?)",
                (user_id, now),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM tenant_provisioning WHERE user_id=?", (user_id,)).fetchone()
            return self._row_to_prov(row)

    @staticmethod
    def _row_to_prov(row: sqlite3.Row) -> dict[str, Any]:
        d = dict(row)
        d.pop("verification_code_hash", None)
        d.pop("verification_expires_at", None)
        d["mobile_verified"] = bool(d.get("mobile_verified"))
        d["forwarding_verified"] = bool(d.get("forwarding_verified"))
        d["trial_caller_verified"] = bool(d.get("trial_caller_verified"))
        return d

    def update_provisioning(self, user_id: str, **fields: Any) -> dict[str, Any]:
        self.get_provisioning(user_id)
        allowed = {
            "connection_mode",
            "selected_provider",
            "subaccount_id",
            "subaccount_status",
            "mobile_number",
            "mobile_verified",
            "verification_code_hash",
            "verification_expires_at",
            "verification_attempts",
            "kyc_status",
            "kyc_entity_type",
            "kyc_country",
            "kyc_reference",
            "provisioning_status",
            "provisioned_number",
            "forwarding_carrier",
            "forwarding_verified",
            "last_error",
            "country_code",
            "forwarding_mode",
            "verification_mode",
            "trial_caller_verified",
        }
        updates = {k: v for k, v in fields.items() if k in allowed}
        for bcol in ("mobile_verified", "forwarding_verified", "trial_caller_verified"):
            if bcol in updates:
                updates[bcol] = int(bool(updates[bcol]))
        updates["updated_at"] = utc_now()
        cols = ", ".join(f"{k}=?" for k in updates)
        vals = list(updates.values()) + [user_id]
        with self._lock:
            self._conn.execute(f"UPDATE tenant_provisioning SET {cols} WHERE user_id=?", vals)
            self._conn.commit()
        return self.get_provisioning(user_id)

    def get_provisioning_verification_internal(self, user_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT verification_code_hash, verification_expires_at, verification_attempts, mobile_number FROM tenant_provisioning WHERE user_id=?",
                (user_id,),
            ).fetchone()
            return dict(row) if row else None


_db_instance: CallReceiverDatabase | None = None


def get_db() -> CallReceiverDatabase:
    global _db_instance
    if _db_instance is None:
        _db_instance = CallReceiverDatabase()
    return _db_instance
