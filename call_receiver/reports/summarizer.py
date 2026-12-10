"""
Pydantic-validated Call Intelligence Report Generator (Blueprint Page 13).
Enforces transcript grounding, preserves unknown/null values, and marks partial/incomplete calls explicitly.
"""
from __future__ import annotations

from typing import Any
from pydantic import BaseModel, Field

from call_receiver.database import CallReceiverDatabase, utc_now
from call_receiver.intelligence.llm_client import CallLLMClient
from call_receiver.memory.session import CallSessionMemory
from call_receiver.reports.actions import extract_grounded_action_items


class ActionItemSchema(BaseModel):
    description: str
    due_at: str | None = None
    evidence_turn_ids: list[str] = Field(default_factory=list)


class TranscriptTurnSchema(BaseModel):
    turn_id: str
    speaker: str
    text: str
    timestamp: str
    delivered: bool = True
    interrupted: bool = False


class CallReportSchema(BaseModel):
    call_id: str
    user_id: str
    provider_call_id: str | None = None
    is_test: bool = False
    started_at: str
    ended_at: str | None = None
    duration_seconds: int = 0
    caller_number: str = "unknown"
    caller_name: str | None = None
    identity_verified: bool = False
    organization: str | None = None
    relationship: str | None = None
    language: str = "en"
    intents: list[str] = Field(default_factory=list)
    category: str = "general"
    priority: str = "medium"
    urgency_reason: str | None = None
    quick_summary: str
    detailed_summary: str
    key_details: list[str] = Field(default_factory=list)
    action_items: list[ActionItemSchema] = Field(default_factory=list)
    callback_requested: bool = False
    callback_time: str | None = None
    transcript: list[TranscriptTurnSchema] = Field(default_factory=list)
    recording_ref: str | None = None
    consent_status: str = "pending"
    status: str = "report_ready"
    confidence_notes: str = "Grounded strictly in call transcript; unverified Caller ID is treated as metadata."
    created_at: str
    report_version: int = 1


class ReportSummarizer:
    def __init__(self, db: CallReceiverDatabase, llm: CallLLMClient) -> None:
        self.db = db
        self.llm = llm

    async def generate_and_persist(
        self,
        *,
        user_id: str,
        call_record: dict[str, Any],
        session: CallSessionMemory | None = None,
    ) -> dict[str, Any]:
        call_id = call_record["call_id"]
        turns = self.db.get_turns(user_id, call_id)
        caller_turns = [t for t in turns if t["speaker"] == "caller"]

        # Ground facts deterministically from session + transcript
        slots = dict(session.confirmed_slots) if session else {}
        intents = list(session.intents) if session else ["general_inquiry"]
        key_details = list(session.key_details) if session else []
        if slots.get("date_time"):
            key_details.append(f"Date/Time: {slots['date_time']}")
        if slots.get("venue"):
            key_details.append(f"Venue: {slots['venue']}")
        dedup_details = list(dict.fromkeys(key_details))

        is_partial = call_record.get("outcome") in {"partial", "disconnected", "error"} or len(caller_turns) == 0
        if not caller_turns:
            quick = "Call ended before caller left a spoken message."
            detailed = "No caller speech turns were captured before disconnect; no facts invented."
            conf = "Incomplete call — zero caller speech turns captured."
        else:
            joined_caller = " ".join(t["text"] for t in caller_turns)
            caller_label = call_record.get("caller_name") or slots.get("caller_name") or "Unknown caller"
            quick = f"{caller_label}: {joined_caller[:180].strip()}"
            detailed = (
                f"Call category: {call_record.get('category', 'general')} ({call_record.get('priority', 'medium')} priority). "
                f"Caller stated: {joined_caller[:600].strip()}"
            )
            if session and session.corrections:
                corr_str = "; ".join(f"{c['slot']}: {c['previous']} -> {c['updated']}" for c in session.corrections)
                detailed += f" Corrections confirmed during call: {corr_str}."
            conf = (
                "Grounded strictly in transcript; partial call disconnect noted."
                if is_partial
                else "Grounded strictly in transcript; caller identity unverified unless known contact."
            )

        # Optional LLM polish strictly bound to existing transcript turns
        if caller_turns and self.llm.is_configured():
            transcript_txt = "\n".join(f"[{t['turn_id']}] {t['speaker']}: {t['text']}" for t in turns)
            polished = await self.llm.complete_json(
                system_prompt=(
                    "Summarize the call strictly from the provided transcript. "
                    "Never invent names, dates, times, organizations, or venues not explicitly stated."
                ),
                user_prompt=(
                    f"Transcript:\n{transcript_txt}\n"
                    f"Confirmed slots: {slots}\n"
                    "Return JSON: {quick_summary: string (1-2 sentences), detailed_summary: string}."
                ),
                max_tokens=300,
            )
            if polished and polished.get("quick_summary"):
                quick = str(polished["quick_summary"])[:320]
            if polished and polished.get("detailed_summary"):
                detailed = str(polished["detailed_summary"])[:1200]

        actions = extract_grounded_action_items(
            session or CallSessionMemory(call_id=call_id, user_id=user_id),
            turns,
        )

        validated = CallReportSchema(
            call_id=call_id,
            user_id=user_id,
            provider_call_id=call_record.get("provider_call_id"),
            is_test=bool(call_record.get("is_test")),
            started_at=call_record["started_at"],
            ended_at=call_record.get("ended_at"),
            duration_seconds=int(call_record.get("duration_seconds") or 0),
            caller_number=call_record.get("caller_number") or "unknown",
            caller_name=call_record.get("caller_name") or slots.get("caller_name"),
            identity_verified=bool(call_record.get("identity_verified")),
            organization=call_record.get("organization") or slots.get("organization"),
            relationship=call_record.get("relationship") or slots.get("relationship"),
            language=call_record.get("language") or "en",
            intents=intents,
            category=call_record.get("category") or "general",
            priority=call_record.get("priority") or "medium",
            urgency_reason=call_record.get("urgency_reason"),
            quick_summary=quick,
            detailed_summary=detailed,
            key_details=dedup_details,
            action_items=[ActionItemSchema(**a) for a in actions],
            callback_requested=bool(slots.get("callback_requested")),
            callback_time=slots.get("callback_time"),
            transcript=[
                TranscriptTurnSchema(
                    turn_id=t["turn_id"],
                    speaker=t["speaker"],
                    text=t["text"],
                    timestamp=t["timestamp"],
                    delivered=t.get("delivered", True),
                    interrupted=t.get("interrupted", False),
                )
                for t in turns
            ],
            recording_ref=call_record.get("recording_ref"),
            consent_status=call_record.get("consent_status") or "pending",
            status="report_ready",
            confidence_notes=conf,
            created_at=utc_now(),
        )
        return self.db.save_report(user_id, call_id, "report_ready", validated.model_dump())
