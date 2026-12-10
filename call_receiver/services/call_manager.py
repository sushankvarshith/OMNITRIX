"""
OMNITRIX AI Call Receiver — Core Call State Machine, Orchestration & Event Bus.
Handles inbound telephony, browser test mode, barge-in cancellation, ordered UI events,
idempotent hangup finalization, and durable async report generation.
"""
from __future__ import annotations

import asyncio
import base64
import json
import logging
import secrets
from collections import defaultdict, deque
from datetime import datetime, timezone
from typing import Any

from fastapi import WebSocket

from call_receiver.config import (
    EXOTEL_PHONE_NUMBER,
    PLIVO_PHONE_NUMBER,
    TELEPHONY_PROVIDER,
    get_provider_readiness,
)
from call_receiver.database import CallReceiverDatabase, utc_now
from call_receiver.intelligence.decision import check_caller_turn_policy
from call_receiver.intelligence.llm_client import CallLLMClient
from call_receiver.intelligence.nlu import analyze_caller_turn
from call_receiver.intelligence.response import build_spoken_reply
from call_receiver.memory.caller import CallerMemoryStore
from call_receiver.memory.knowledge import KnowledgeStore
from call_receiver.memory.session import CallSessionMemory
from call_receiver.reports.summarizer import ReportSummarizer
from call_receiver.reports.transcript import TranscriptManager
from call_receiver.services.notifications import NotificationService
from call_receiver.services.permissions import mask_phone_for_log, sanitize_caller_text
from call_receiver.services.usage import QuotaExceededError, UsageMeter
from call_receiver.skills.assistant import get_persona_instruction
from call_receiver.telephony.media_stream import (
    compute_pcm16_rms_normalized,
    encode_outbound_audio,
    normalize_inbound_audio,
)
from call_receiver.telephony.provider import TelephonyProvider, get_provider
from call_receiver.telephony.provisioning import ProvisioningService
from call_receiver.telephony.router import CallRouter
from call_receiver.voice.interruption import BargeInController
from call_receiver.voice.stt import StreamingSTT
from call_receiver.voice.tts import StreamingTTS
from call_receiver.voice.vad import EnergyVAD

logger = logging.getLogger("call_receiver.manager")


class CallManager:
    def __init__(self, db: CallReceiverDatabase) -> None:
        self.db = db
        self.router = CallRouter(db)
        self.llm = CallLLMClient()
        self.stt = StreamingSTT()
        self.tts = StreamingTTS()
        self.caller_memory = CallerMemoryStore(db)
        self.knowledge = KnowledgeStore(db)
        self.transcripts = TranscriptManager(db)
        self.summarizer = ReportSummarizer(db, self.llm)
        self.notifications = NotificationService(db)
        self.usage = UsageMeter(db)
        self.provisioning = ProvisioningService(db)

        self._sessions: dict[str, CallSessionMemory] = {}
        self._barge_in: dict[str, BargeInController] = {}
        self._stream_tokens: dict[str, str] = {}
        self._call_owners: dict[str, str] = {}
        self._media_sockets: dict[str, tuple[WebSocket, TelephonyProvider, str]] = {}

        # Per-tenant ordered UI event bus
        self._user_seq: dict[str, int] = defaultdict(int)
        self._user_events: dict[str, deque[dict[str, Any]]] = defaultdict(lambda: deque(maxlen=250))
        self._ui_sockets: dict[str, set[WebSocket]] = defaultdict(set)
        self._active_call_by_user: dict[str, str] = {}

        self._worker_task: asyncio.Task | None = None
        self._stop_event = asyncio.Event()

    def start_background_worker(self) -> None:
        if self._worker_task is None or self._worker_task.done():
            self._stop_event.clear()
            self._worker_task = asyncio.create_task(self._report_worker_loop())

    async def stop_background_worker(self) -> None:
        self._stop_event.set()
        if self._worker_task and not self._worker_task.done():
            self._worker_task.cancel()
            try:
                await self._worker_task
            except asyncio.CancelledError:
                pass

    async def _report_worker_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                jobs = self.db.list_pending_report_jobs(limit=5)
                for job in jobs:
                    await self.process_report_job(job["user_id"], job["call_id"], attempts=int(job["attempts"]))
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.warning("Report worker iteration error: %s", e)
            await asyncio.sleep(0.5)

    async def emit_ui_event(
        self,
        *,
        user_id: str,
        event_type: str,
        session_id: str = "",
        data: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        self._user_seq[user_id] += 1
        seq = self._user_seq[user_id]
        envelope = {
            "type": event_type,
            "session_id": session_id,
            "sequence": seq,
            "timestamp": utc_now(),
            "data": data or {},
        }
        self._user_events[user_id].append(envelope)

        dead: list[WebSocket] = []
        for ws in list(self._ui_sockets.get(user_id, set())):
            try:
                await ws.send_json(envelope)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self._ui_sockets[user_id].discard(ws)
        return envelope

    def _tenant_llm_overrides(self, user_id: str) -> dict[str, str]:
        overrides: dict[str, str] = {}
        for prov in ("gemini", "openai", "groq"):
            k = self.db.get_decrypted_user_api_key(user_id, prov)
            if k:
                overrides[prov] = k
        return overrides

    def get_snapshot_for_user(self, user_id: str, after_seq: int = 0, owner_name_hint: str = "Owner") -> dict[str, Any]:
        settings = self.db.get_settings(user_id, owner_name_hint=owner_name_hint)
        readiness = get_provider_readiness()
        active_cid = self._active_call_by_user.get(user_id)
        active_call = self.db.get_call(user_id, active_cid) if active_cid else None
        state = "OFFLINE"
        if active_call:
            state = active_call["state"]
        elif settings["enabled"]:
            state = "READY"
        missed = [ev for ev in self._user_events.get(user_id, []) if ev["sequence"] > after_seq]
        usage_overview = self.usage.get_tenant_usage_overview(user_id)
        provisioning_state = self.provisioning.evaluate_gates(user_id)
        return {
            "user_id": user_id,
            "agent_state": state,
            "settings": settings,
            "readiness": readiness,
            "active_call": active_call,
            "sequence": self._user_seq[user_id],
            "missed_events": missed,
            "usage": usage_overview,
            "provisioning": provisioning_state,
        }

    def register_ui_socket(self, user_id: str, ws: WebSocket) -> None:
        self._ui_sockets[user_id].add(ws)

    def unregister_ui_socket(self, user_id: str, ws: WebSocket) -> None:
        self._ui_sockets[user_id].discard(ws)

    # ── Activation Controls ──
    async def set_agent_enabled(self, user_id: str, enabled: bool, owner_name_hint: str = "Owner") -> dict[str, Any]:
        self.db.get_settings(user_id, owner_name_hint=owner_name_hint)
        settings = self.db.update_settings(user_id, {"enabled": enabled})
        if enabled and not self.db.list_routes(user_id):
            default_num = EXOTEL_PHONE_NUMBER if TELEPHONY_PROVIDER == "exotel" else PLIVO_PHONE_NUMBER
            clean_default = "".join(c for c in (default_num or "") if c.isdigit() or c == "+")
            if clean_default and self.db.resolve_route_by_number(clean_default) is None:
                try:
                    self.db.upsert_route(user_id, clean_default, provider=TELEPHONY_PROVIDER, label="Server Default Line")
                    self.db.update_provisioning(
                        user_id,
                        selected_provider=TELEPHONY_PROVIDER,
                        provisioned_number=clean_default,
                        provisioning_status="active",
                    )
                except PermissionError:
                    pass
        state = "READY" if enabled else "OFFLINE"
        prov_state = self.db.get_provisioning(user_id)
        forwarding_may_remain = (not enabled) and bool(prov_state.get("forwarding_verified"))
        self.db.log_consent_audit(user_id, "agent_activation", f"Set enabled={enabled}")
        await self.emit_ui_event(
            user_id=user_id,
            event_type="agent.status",
            data={
                "enabled": enabled,
                "state": state,
                "activation_mode": settings["activation_mode"],
                "forwarding_may_remain_active": forwarding_may_remain,
            },
        )
        return self.get_snapshot_for_user(user_id)

    # ── Browser Test Session & Live Telephony Session Lifecycle ──
    async def start_test_session(
        self,
        *,
        user_id: str,
        caller_number: str = "+910000000000",
        caller_name: str | None = None,
        owner_name_hint: str = "Owner",
        language: str | None = None,
    ) -> dict[str, Any]:
        settings = dict(self.db.get_settings(user_id, owner_name_hint=owner_name_hint))
        self.usage.check_can_start_call(user_id)
        if not settings["enabled"]:
            settings = self.db.update_settings(user_id, {"enabled": True})
            await self.emit_ui_event(user_id=user_id, event_type="agent.status", data={"enabled": True, "state": "READY"})
        if language == "en":
            # Test language is session-scoped; do not modify the owner's saved call settings.
            settings = {**settings, "primary_language": "en"}

        call_rec, _ = self.db.create_or_get_call(
            user_id=user_id,
            provider="browser_test",
            provider_call_id=f"test-{secrets.token_hex(6)}",
            caller_number=caller_number,
            is_test=True,
            state="RINGING",
            language=settings.get("primary_language", "en"),
        )
        cid = call_rec["call_id"]
        if caller_name:
            self.db.update_call(user_id, cid, caller_name=caller_name)
            call_rec["caller_name"] = caller_name

        mem = self._init_session_memory(user_id, call_rec, settings)
        self._active_call_by_user[user_id] = cid
        await self.emit_ui_event(
            user_id=user_id,
            event_type="call.started",
            session_id=cid,
            data={"call": call_rec, "is_test": True},
        )
        await self.emit_ui_event(user_id=user_id, event_type="call.state", session_id=cid, data={"state": "RINGING"})

        # Build opening greeting (identifies AI assistant + recording disclosure if enabled)
        owner = settings.get("owner_name") or owner_name_hint
        greeting = (settings.get("greeting") or f"Hello, I'm {owner}'s AI assistant. They're unavailable right now. How can I help?").strip()
        if settings.get("recording_consent_required") and settings.get("allow_recording"):
            greeting += " Please note this call is being transcribed for the owner."

        mem.greeted = True
        self.db.update_call(user_id, cid, state="SPEAKING")
        await self.emit_ui_event(user_id=user_id, event_type="call.state", session_id=cid, data={"state": "SPEAKING"})

        turn = self.transcripts.record_ai_turn(
            call_id=cid,
            user_id=user_id,
            text=greeting,
            delivered=True,
            interrupted=False,
            language=mem.language,
        )
        mem.append_turn(turn)
        await self.emit_ui_event(user_id=user_id, event_type="transcript.final", session_id=cid, data=turn)

        self.db.update_call(user_id, cid, state="LISTENING")
        await self.emit_ui_event(user_id=user_id, event_type="call.state", session_id=cid, data={"state": "LISTENING"})

        return {
            "call": self.db.get_call(user_id, cid),
            "opening_turn": turn,
            "is_test": True,
        }

    def _init_session_memory(self, user_id: str, call_rec: dict[str, Any], settings: dict[str, Any]) -> CallSessionMemory:
        cid = call_rec["call_id"]
        contact = self.caller_memory.lookup(user_id, call_rec.get("caller_number", ""))
        mem = CallSessionMemory(
            call_id=cid,
            user_id=user_id,
            timezone=settings.get("schedule_timezone", "Asia/Kolkata"),
            started_at=call_rec["started_at"],
            language=settings.get("primary_language", "en"),
        )
        if call_rec.get("caller_name"):
            mem.update_slot("caller_name", call_rec["caller_name"])
        elif contact and contact.get("name"):
            # Caller ID contact is treated as prior metadata hint, not verified proof
            mem.update_slot("caller_name", contact["name"])
            if contact.get("relationship"):
                mem.update_slot("relationship", contact["relationship"])
        self._sessions[cid] = mem
        self._barge_in[cid] = BargeInController()
        return mem

    async def process_caller_turn(
        self,
        *,
        user_id: str,
        call_id: str,
        caller_text: str,
        is_partial: bool = False,
    ) -> dict[str, Any]:
        call_rec = self.db.get_call(user_id, call_id)
        if not call_rec:
            raise ValueError("Call session not found for tenant.")
        if call_rec.get("finalized"):
            raise ValueError("Call session has already ended.")

        clean_text = sanitize_caller_text(caller_text)
        if not clean_text:
            return {"ignored": True, "reason": "empty_or_noise"}

        if is_partial:
            await self.emit_ui_event(
                user_id=user_id,
                event_type="transcript.partial",
                session_id=call_id,
                data={"speaker": "caller", "text": clean_text},
            )
            return {"partial": True, "text": clean_text}

        settings = self.db.get_settings(user_id)
        owner_name = settings.get("owner_name") or "Owner"
        mem = self._sessions.get(call_id) or self._init_session_memory(user_id, call_rec, settings)
        ctrl = self._barge_in.setdefault(call_id, BargeInController())

        # Barge-in if AI was currently speaking
        cancelled_handle = ctrl.cancel_active()
        if cancelled_handle:
            await self._flush_telephony_audio(call_id)

        # Record final caller turn
        c_turn = self.transcripts.record_caller_turn(
            call_id=call_id,
            user_id=user_id,
            text=clean_text,
            language=mem.language,
        )
        mem.append_turn(c_turn)
        await self.emit_ui_event(user_id=user_id, event_type="transcript.final", session_id=call_id, data=c_turn)

        # Transition -> THINKING
        self.db.update_call(user_id, call_id, state="THINKING")
        await self.emit_ui_event(user_id=user_id, event_type="call.state", session_id=call_id, data={"state": "THINKING"})

        # Check safety / prompt injection / consent / emergency policy first
        policy = check_caller_turn_policy(caller_text=clean_text, settings=settings, owner_name=owner_name)
        readiness = get_provider_readiness()
        supported_langs = readiness["supported_languages"]

        approved_kb = self.knowledge.retrieve_shareable(user_id, clean_text)
        persona_note = get_persona_instruction(settings.get("persona", "assistant"), settings.get("custom_instructions", ""))
        tone_note = (
            f"Tone: {settings.get('conversation_tone', 'calm_professional')}. "
            f"Availability: {'available' if settings.get('owner_available') else 'unavailable'}. "
            f"Focus: {settings.get('business_personal_mode', 'balanced')}. "
            f"Callback policy: {settings.get('callback_preference', 'ask_preferred_time')}."
        )
        llm_overrides = self._tenant_llm_overrides(user_id)
        nlu = await analyze_caller_turn(
            llm=self.llm,
            caller_text=clean_text,
            session=mem,
            owner_name=owner_name,
            persona=settings.get("persona", "assistant"),
            custom_instructions=f"{persona_note} {tone_note}".strip(),
            approved_knowledge=approved_kb,
            supported_languages=supported_langs,
            turn_id=c_turn["turn_id"],
            llm_key_overrides=llm_overrides,
        )

        # Update session memory slots (latest confirmed overrides previous)
        if nlu.caller_name:
            mem.update_slot("caller_name", nlu.caller_name, source_turn_id=c_turn["turn_id"])
            self.db.update_call(user_id, call_id, caller_name=nlu.caller_name)
        if nlu.organization:
            mem.update_slot("organization", nlu.organization, source_turn_id=c_turn["turn_id"])
            self.db.update_call(user_id, call_id, organization=nlu.organization)
        if nlu.relationship:
            mem.update_slot("relationship", nlu.relationship, source_turn_id=c_turn["turn_id"])
            self.db.update_call(user_id, call_id, relationship=nlu.relationship)
        if nlu.date_time:
            mem.update_slot("date_time", nlu.date_time, source_turn_id=c_turn["turn_id"])
        if nlu.venue:
            mem.update_slot("venue", nlu.venue, source_turn_id=c_turn["turn_id"])
        if nlu.callback_requested:
            mem.update_slot("callback_requested", True, source_turn_id=c_turn["turn_id"])
        if nlu.callback_time:
            mem.update_slot("callback_time", nlu.callback_time, source_turn_id=c_turn["turn_id"])
        for it in nlu.intents:
            mem.add_intent(it)
        for kd in nlu.key_details:
            mem.add_key_detail(kd)

        if policy["consent_update"]:
            mem.consent_status = policy["consent_update"]
            self.db.update_call(user_id, call_id, consent_status=policy["consent_update"])
            self.db.log_consent_audit(user_id, "consent_declined", "Caller declined recording/transcription.", call_id=call_id)

        next_category = "urgent" if policy["trigger_emergency"] else nlu.category
        next_priority = "critical" if policy["trigger_emergency"] else nlu.priority
        mem.category = next_category
        mem.priority = next_priority
        mem.urgency_reason = nlu.urgency_reason or ("Emergency keywords detected." if policy["trigger_emergency"] else mem.urgency_reason)
        self.db.update_call(
            user_id,
            call_id,
            category=next_category,
            priority=next_priority,
            urgency_reason=mem.urgency_reason,
            language=nlu.language,
        )

        await self.emit_ui_event(
            user_id=user_id,
            event_type="intent.updated",
            session_id=call_id,
            data={
                "intents": mem.intents,
                "category": next_category,
                "slots": mem.confirmed_slots,
                "missing_info": nlu.missing_info,
                "language": nlu.language,
            },
        )
        await self.emit_ui_event(
            user_id=user_id,
            event_type="priority.updated",
            session_id=call_id,
            data={"priority": next_priority, "urgency_reason": mem.urgency_reason},
        )

        # Critical alert immediately during active call!
        if next_priority == "critical":
            notif_list = await self.notifications.notify_owner(
                user_id=user_id,
                call_id=call_id,
                priority="critical",
                message=f"CRITICAL CALL: {mem.urgency_reason or clean_text[:120]}",
                settings=settings,
                phase="during_call",
            )
            for n in notif_list:
                await self.emit_ui_event(user_id=user_id, event_type="notification.status", session_id=call_id, data=n)

        if policy["override_reply"]:
            reply_text = policy["override_reply"]
            reply_lang = mem.language
        else:
            reply_text, reply_lang = build_spoken_reply(
                nlu=nlu,
                session=mem,
                owner_name=owner_name,
                supported_languages=supported_langs,
                approved_knowledge=approved_kb,
            )

        mem.language = reply_lang

        # Transition -> SPEAKING and stream TTS chunks with barge-in support
        self.db.update_call(user_id, call_id, state="SPEAKING")
        await self.emit_ui_event(user_id=user_id, event_type="call.state", session_id=call_id, data={"state": "SPEAKING"})

        ai_turn = self.transcripts.record_ai_turn(
            call_id=call_id,
            user_id=user_id,
            text=reply_text,
            delivered=False,
            interrupted=False,
            language=reply_lang,
        )
        handle = ctrl.begin_speech(ai_turn["turn_id"], reply_text)

        dg_override = self.db.get_decrypted_user_api_key(user_id, "deepgram") if call_id in self._media_sockets else None
        smallest_override = self.db.get_decrypted_user_api_key(user_id, "smallest") if call_id in self._media_sockets else None
        async for chunk in self.tts.synthesize_chunks(
            reply_text,
            voice_id=settings.get("voice_id", "male-calm"),
            language=reply_lang,
            cancel_event=handle.cancel_event,
            deepgram_api_key=dg_override,
            smallest_api_key=smallest_override,
            skip_external=call_id not in self._media_sockets,
        ):
            if handle.cancel_event.is_set():
                break
            ctrl.mark_chunk_delivered(handle, chunk["chunk_text"])
            pcm = chunk["pcm16_16k"]
            rms = compute_pcm16_rms_normalized(pcm) if pcm else 0.35
            await self.emit_ui_event(
                user_id=user_id,
                event_type="audio.level",
                session_id=call_id,
                data={"inbound": 0.0, "outbound": round(rms, 3), "chunk_text": chunk["chunk_text"]},
            )
            if chunk["provider_audio"] and call_id in self._media_sockets:
                await self._send_telephony_audio(call_id, pcm)

        was_interrupted = handle.cancel_event.is_set()
        delivered_text = handle.delivered_text() or ("" if was_interrupted else reply_text)
        if was_interrupted:
            self.db.update_turn_delivery(
                user_id,
                ai_turn["turn_id"],
                text=delivered_text or "[interrupted before playback]",
                delivered=bool(delivered_text),
                interrupted=True,
            )
            ai_turn["text"] = delivered_text or "[interrupted before playback]"
            ai_turn["delivered"] = bool(delivered_text)
            ai_turn["interrupted"] = True
        else:
            handle.completed = True
            self.db.update_turn_delivery(user_id, ai_turn["turn_id"], delivered=True, interrupted=False)
            ai_turn["delivered"] = True

        mem.append_turn(ai_turn)
        self.usage.record_turn_usage(
            user_id=user_id,
            call_id=call_id,
            stt_seconds=max(1.0, round(len(clean_text.split()) * 0.45, 2)),
            tts_chars=len(reply_text),
            llm_tokens_in=max(40, len(clean_text) // 4 + 120),
            llm_tokens_out=max(20, len(reply_text) // 4 + 40),
        )
        await self.emit_ui_event(user_id=user_id, event_type="transcript.final", session_id=call_id, data=ai_turn)
        await self.emit_ui_event(user_id=user_id, event_type="audio.level", session_id=call_id, data={"inbound": 0.0, "outbound": 0.0})

        should_close = bool(nlu.wants_closing and not was_interrupted and "?" not in reply_text)
        if should_close:
            await self.end_session(user_id=user_id, call_id=call_id, disconnect_reason="natural_closing", partial=False)
        else:
            self.db.update_call(user_id, call_id, state="LISTENING")
            await self.emit_ui_event(user_id=user_id, event_type="call.state", session_id=call_id, data={"state": "LISTENING"})

        return {
            "caller_turn": c_turn,
            "ai_turn": ai_turn,
            "nlu": nlu.model_dump(),
            "policy_blocked": policy["blocked_reason"],
            "closed": should_close,
        }

    async def interrupt_session(self, *, user_id: str, call_id: str) -> dict[str, Any]:
        call_rec = self.db.get_call(user_id, call_id)
        if not call_rec or call_rec.get("finalized"):
            return {"interrupted": False}
        ctrl = self._barge_in.get(call_id)
        handle = ctrl.cancel_active() if ctrl else None
        await self._flush_telephony_audio(call_id)
        self.db.update_call(user_id, call_id, state="LISTENING")
        await self.emit_ui_event(user_id=user_id, event_type="audio.level", session_id=call_id, data={"inbound": 0.15, "outbound": 0.0})
        await self.emit_ui_event(user_id=user_id, event_type="call.state", session_id=call_id, data={"state": "LISTENING", "barge_in": True})
        return {"interrupted": True, "cancelled_turn_id": handle.turn_id if handle else None}

    async def emit_audio_level(self, *, user_id: str, call_id: str, inbound: float = 0.0, outbound: float = 0.0) -> dict[str, Any]:
        return await self.emit_ui_event(
            user_id=user_id,
            event_type="audio.level",
            session_id=call_id,
            data={
                "inbound": round(min(1.0, max(0.0, inbound)), 3),
                "outbound": round(min(1.0, max(0.0, outbound)), 3),
            },
        )

    async def end_session(
        self,
        *,
        user_id: str,
        call_id: str,
        disconnect_reason: str = "hangup",
        partial: bool = False,
        await_report: bool = True,
    ) -> dict[str, Any]:
        """Idempotent hangup & durable report finalization (safe on duplicate hangup webhooks)."""
        call_rec = self.db.get_call(user_id, call_id)
        if not call_rec:
            raise ValueError("Call session not found.")
        if call_rec.get("finalized"):
            rep = self.db.get_report(user_id, call_id)
            return {"call": call_rec, "report": rep, "idempotent_duplicate": True}

        ctrl = self._barge_in.get(call_id)
        if ctrl:
            ctrl.cancel_active()

        ended_at = utc_now()
        try:
            st_dt = datetime.fromisoformat(call_rec["started_at"].replace("Z", "+00:00"))
            en_dt = datetime.fromisoformat(ended_at.replace("Z", "+00:00"))
            dur = max(0, int((en_dt - st_dt).total_seconds()))
        except Exception:
            dur = 0

        outcome = "partial" if partial else "completed"
        updated_call = self.db.update_call(
            user_id,
            call_id,
            state="REPORTING",
            outcome=outcome,
            ended_at=ended_at,
            duration_seconds=dur,
            disconnect_reason=disconnect_reason,
            finalized=True,
        )
        if self._active_call_by_user.get(user_id) == call_id:
            self._active_call_by_user.pop(user_id, None)
        self.usage.record_call_duration(user_id=user_id, call_id=call_id, call_seconds=dur)

        await self.emit_ui_event(
            user_id=user_id,
            event_type="call.ended",
            session_id=call_id,
            data={"outcome": outcome, "duration_seconds": dur, "disconnect_reason": disconnect_reason},
        )
        await self.emit_ui_event(user_id=user_id, event_type="call.state", session_id=call_id, data={"state": "REPORTING"})

        self.db.enqueue_report_job(user_id, call_id)
        await self.emit_ui_event(user_id=user_id, event_type="report.pending", session_id=call_id, data={"call_id": call_id})

        report = None
        if await_report:
            report = await self.process_report_job(user_id, call_id, attempts=0)

        return {"call": self.db.get_call(user_id, call_id) or updated_call, "report": report, "idempotent_duplicate": False}

    async def process_report_job(self, user_id: str, call_id: str, attempts: int = 0) -> dict[str, Any] | None:
        call_rec = self.db.get_call(user_id, call_id)
        if not call_rec:
            self.db.update_report_job(call_id, "failed", attempts + 1, "Call missing")
            return None
        session = self._sessions.get(call_id)
        settings = self.db.get_settings(user_id)
        try:
            report = await self.summarizer.generate_and_persist(user_id=user_id, call_record=call_rec, session=session)
            self.db.update_report_job(call_id, "completed", attempts + 1, "")
            if call_rec.get("caller_name") and call_rec.get("caller_number") not in ("", "unknown"):
                self.caller_memory.remember_caller(
                    user_id=user_id,
                    phone_number=call_rec["caller_number"],
                    name=call_rec["caller_name"],
                    relationship=call_rec.get("relationship") or "unknown",
                    preferred_language=call_rec.get("language") or "en",
                )

            self.db.update_call(user_id, call_id, state="COMPLETED")
            await self.emit_ui_event(user_id=user_id, event_type="report.ready", session_id=call_id, data={"report": report})
            await self.emit_ui_event(user_id=user_id, event_type="call.state", session_id=call_id, data={"state": "COMPLETED"})

            prio = call_rec.get("priority", "medium")
            qs = report.get("report", {}).get("quick_summary", "Call ended.")
            notifs = await self.notifications.notify_owner(
                user_id=user_id,
                call_id=call_id,
                priority=prio,
                message=f"[{prio.upper()}] {qs}",
                settings=settings,
                phase="post_call",
            )
            for n in notifs:
                await self.emit_ui_event(user_id=user_id, event_type="notification.status", session_id=call_id, data=n)

            next_state = "READY" if settings.get("enabled") else "OFFLINE"
            await self.emit_ui_event(user_id=user_id, event_type="agent.status", data={"enabled": settings.get("enabled"), "state": next_state})
            return report
        except Exception as e:
            logger.error("Report job failed for %s: %s", call_id, e)
            next_status = "retry" if attempts + 1 < 3 else "failed"
            self.db.update_report_job(call_id, next_status, attempts + 1, str(e))
            if next_status == "failed":
                self.db.save_report(
                    user_id,
                    call_id,
                    "report_failed",
                    {
                        "call_id": call_id,
                        "user_id": user_id,
                        "status": "report_failed",
                        "quick_summary": "Report generation failed; raw transcript preserved.",
                        "detailed_summary": str(e),
                    },
                )
                self.db.update_call(user_id, call_id, state="ERROR")
                await self.emit_ui_event(user_id=user_id, event_type="report.failed", session_id=call_id, data={"error": str(e)})
            return None

    async def _prepare_inbound_call(
        self,
        *,
        provider_name: str,
        full_url: str,
        headers: dict[str, str],
        params: dict[str, Any],
    ) -> dict[str, Any]:
        prov = get_provider(provider_name or TELEPHONY_PROVIDER)
        if not prov.verify_webhook(full_url, headers, params):
            logger.warning("Rejected unauthenticated %s webhook", prov.name)
            return {"status": 403, "prov": prov, "xml": prov.build_decline_xml("Unauthorized request."), "accepted": False}

        parsed = prov.parse_inbound(params)
        logger.info(
            "Inbound %s call from %s -> %s (status=%s)",
            prov.name,
            mask_phone_for_log(parsed["caller_number"]),
            mask_phone_for_log(parsed["to_number"]),
            parsed["call_status"],
        )
        decision = self.router.resolve_and_decide(
            to_number=parsed["to_number"],
            caller_number=parsed["caller_number"],
            forwarded_from=parsed.get("forwarded_from", ""),
        )
        if not decision["accepted"]:
            if decision.get("log_missed_offline") and decision.get("user_id"):
                uid_off = decision["user_id"]
                missed_rec, created_off = self.db.create_or_get_call(
                    user_id=uid_off,
                    provider=prov.name,
                    provider_call_id=parsed["provider_call_id"] or f"missed-{secrets.token_hex(6)}",
                    caller_number=parsed["caller_number"],
                    is_test=False,
                    state="COMPLETED",
                    language="en",
                    call_source="forwarded_live" if parsed.get("forwarded_from") else "direct_trial",
                    forwarded_from=parsed.get("forwarded_from", ""),
                )
                if created_off:
                    self.db.update_call(
                        uid_off,
                        missed_rec["call_id"],
                        outcome="missed_offline",
                        disconnect_reason="agent_deactivated",
                        finalized=True,
                        ended_at=utc_now(),
                    )
                    await self.emit_ui_event(
                        user_id=uid_off,
                        event_type="call.missed_offline",
                        session_id=missed_rec["call_id"],
                        data={"caller_number": parsed["caller_number"], "forwarded_from": parsed.get("forwarded_from", "")},
                    )
            return {"status": 200, "prov": prov, "xml": prov.build_decline_xml(decision["reason"]), "accepted": False, "reason": decision["reason"]}

        user_id = decision["user_id"]
        try:
            self.usage.check_can_start_call(user_id)
        except QuotaExceededError as qerr:
            return {"status": 200, "prov": prov, "xml": prov.build_decline_xml(qerr.reason), "accepted": False, "reason": qerr.reason}
        settings = decision["settings"]
        if decision["action"] == "transfer":
            return {"status": 200, "prov": prov, "xml": prov.build_transfer_xml(decision["transfer_number"], "Connecting your call now."), "accepted": False, "reason": "transfer"}

        call_rec, created = self.db.create_or_get_call(
            user_id=user_id,
            provider=prov.name,
            provider_call_id=parsed["provider_call_id"] or f"{prov.name}-{secrets.token_hex(6)}",
            caller_number=parsed["caller_number"],
            is_test=False,
            state="RINGING",
            language=settings.get("primary_language", "en"),
            call_source="forwarded_live" if parsed.get("forwarded_from") else "direct_trial",
            forwarded_from=parsed.get("forwarded_from", ""),
        )
        cid = call_rec["call_id"]
        self._call_owners[cid] = user_id
        if created:
            self._init_session_memory(user_id, call_rec, settings)
            self._active_call_by_user[user_id] = cid
            await self.emit_ui_event(user_id=user_id, event_type="call.started", session_id=cid, data={"call": call_rec, "is_test": False})
            await self.emit_ui_event(user_id=user_id, event_type="call.state", session_id=cid, data={"state": "RINGING"})

        token = self._stream_tokens.get(cid) or secrets.token_urlsafe(24)
        self._stream_tokens[cid] = token
        owner = settings.get("owner_name") or "the owner"
        greeting = settings.get("greeting") or f"Hello, I'm {owner}'s AI assistant. How can I help?"
        ws_url = (
            prov.build_voicebot_url(call_id=cid, stream_token=token)
            if hasattr(prov, "build_voicebot_url")
            else f"/api/call-receiver/telephony/media/{prov.name}?call_id={cid}&token={token}"
        )
        return {
            "status": 200,
            "prov": prov,
            "accepted": True,
            "call_id": cid,
            "ws_url": ws_url,
            "xml": prov.build_answer_xml(call_id=cid, stream_token=token, greeting=greeting),
        }

    # ── Telephony Webhook & Bidirectional Media Stream Handling ──
    async def handle_inbound_webhook(
        self,
        *,
        provider_name: str,
        full_url: str,
        headers: dict[str, str],
        params: dict[str, Any],
    ) -> tuple[int, str]:
        prep = await self._prepare_inbound_call(
            provider_name=provider_name,
            full_url=full_url,
            headers=headers,
            params=params,
        )
        return prep["status"], prep["xml"]

    async def handle_inbound_voicebot_json(
        self,
        *,
        provider_name: str,
        full_url: str,
        headers: dict[str, str],
        params: dict[str, Any],
    ) -> tuple[int, dict[str, Any]]:
        prep = await self._prepare_inbound_call(
            provider_name=provider_name,
            full_url=full_url,
            headers=headers,
            params=params,
        )
        if not prep.get("accepted"):
            return prep["status"], {"url": "", "declined": True, "reason": prep.get("reason", "declined")}
        return 200, {"url": prep["ws_url"]}

    async def handle_telephony_event(
        self,
        *,
        provider_name: str,
        full_url: str,
        headers: dict[str, str],
        params: dict[str, Any],
    ) -> dict[str, Any]:
        prov = get_provider(provider_name or TELEPHONY_PROVIDER)
        if not prov.verify_webhook(full_url, headers, params):
            return {"accepted": False, "status_code": 403}
        parsed = prov.parse_inbound(params)
        call_rec = self.db.get_call_by_provider_id(prov.name, parsed["provider_call_id"]) if parsed["provider_call_id"] else None
        if not call_rec:
            return {"accepted": True, "ignored": "unknown_call"}
        if parsed["call_status"] in {"completed", "hangup", "busy", "failed", "no-answer", "canceled"}:
            await self.end_session(
                user_id=call_rec["user_id"],
                call_id=call_rec["call_id"],
                disconnect_reason=parsed["hangup_cause"] or parsed["call_status"],
                partial=parsed["call_status"] in {"failed", "busy"},
                await_report=True,
            )
        return {"accepted": True, "call_id": call_rec["call_id"]}

    def verify_media_stream_token(self, call_id: str, token: str | None) -> bool:
        expected = self._stream_tokens.get(call_id)
        return bool(expected and token and secrets.compare_digest(expected, token))

    async def handle_media_ws(
        self,
        ws: WebSocket,
        provider_name: str,
        call_id: str = "",
        *,
        fallback_to: str = "",
        fallback_caller: str = "",
    ) -> None:
        """
        Bidirectional telephony audio WebSocket handler (Plivo / Exotel AgentStream).
        Supports pre-allocated sessions (?call_id=...) and direct Exotel Static Voicebot wss:// sessions
        initialized on the incoming "start" event.
        """
        prov = get_provider(provider_name)
        call_rec = None
        if call_id:
            owner_uid = self._call_owners.get(call_id) or (
                self._sessions[call_id].user_id if call_id in self._sessions else None
            )
            if owner_uid:
                call_rec = self.db.get_call(owner_uid, call_id)
            else:
                for uid_cand, cid_cand in list(self._active_call_by_user.items()):
                    if cid_cand == call_id:
                        call_rec = self.db.get_call(uid_cand, call_id)
                        break
            if not call_rec:
                await ws.close(code=1008)
                return

        stream_id = call_id or f"stream-{secrets.token_hex(4)}"
        if call_rec:
            self._media_sockets[call_id] = (ws, prov, stream_id)
        vad = EnergyVAD()
        utterance_buf = bytearray()
        greeted = False
        if call_rec:
            user_id = call_rec["user_id"]
            self.db.update_call(user_id, call_id, state="LISTENING")
            await self.emit_ui_event(user_id=user_id, event_type="call.state", session_id=call_id, data={"state": "LISTENING"})
        else:
            user_id = ""

        try:
            while True:
                raw_msg = await ws.receive_text()
                pkt = json.loads(raw_msg)
                ev = pkt.get("event")
                if ev in {"connected", "mark"}:
                    continue
                if ev == "dtmf":
                    digit = (pkt.get("dtmf") or {}).get("digit")
                    if digit and call_rec:
                        logger.info("DTMF received on %s: %s", call_id, digit)
                    continue
                if ev == "start":
                    start_obj = pkt.get("start") if isinstance(pkt.get("start"), dict) else {}
                    stream_id = (
                        start_obj.get("stream_sid")
                        or pkt.get("stream_sid")
                        or pkt.get("streamId")
                        or stream_id
                    )
                    if not call_rec:
                        to_num = str(start_obj.get("to") or fallback_to or EXOTEL_PHONE_NUMBER or "").strip()
                        from_num = str(start_obj.get("from") or fallback_caller or "unknown").strip()
                        fwd_num = str((start_obj.get("custom_parameters") or {}).get("forwarded_from") or "").strip()
                        decision = self.router.resolve_and_decide(
                            to_number=to_num,
                            caller_number=from_num,
                            forwarded_from=fwd_num,
                        )
                        if not decision["accepted"]:
                            await ws.close(code=1008)
                            return
                        user_id = decision["user_id"]
                        settings = decision["settings"]
                        call_rec, created = self.db.create_or_get_call(
                            user_id=user_id,
                            provider=prov.name,
                            provider_call_id=str(start_obj.get("call_sid") or f"{prov.name}-{secrets.token_hex(6)}"),
                            caller_number=from_num,
                            is_test=False,
                            state="LISTENING",
                            language=settings.get("primary_language", "en"),
                            call_source="forwarded_live" if fwd_num else "direct_trial",
                            forwarded_from=fwd_num,
                        )
                        call_id = call_rec["call_id"]
                        if created:
                            self._init_session_memory(user_id, call_rec, settings)
                            self._active_call_by_user[user_id] = call_id
                            await self.emit_ui_event(user_id=user_id, event_type="call.started", session_id=call_id, data={"call": call_rec, "is_test": False})
                            await self.emit_ui_event(user_id=user_id, event_type="call.state", session_id=call_id, data={"state": "LISTENING"})
                    self._media_sockets[call_id] = (ws, prov, stream_id)
                    if not greeted and call_rec:
                        greeted = True
                        settings = self.db.get_settings(user_id)
                        lang = settings.get("primary_language", "en")
                        owner = settings.get("owner_name") or "the owner"
                        greeting = settings.get("greeting") or (
                            f"నమస్కారం, నేను {owner} గారి AI అసిస్టెంట్ ను మాట్లాడుతున్నాను. ఎలా సహాయం చేయగలను?"
                            if lang == "te"
                            else f"नमस्ते, मैं {owner} का AI असिस्टेंट हूँ। कैसे मदद कर सकता हूँ?"
                            if lang == "hi"
                            else f"Hello, I'm {owner}'s AI assistant. How can I help you today?"
                        )
                        g_turn = self.transcripts.record_ai_turn(
                            call_id=call_id,
                            user_id=user_id,
                            text=greeting,
                            delivered=True,
                            interrupted=False,
                            language=lang,
                        )
                        mem = self._sessions.get(call_id)
                        if mem:
                            mem.append_turn(g_turn)
                        await self.emit_ui_event(user_id=user_id, event_type="transcript.final", session_id=call_id, data=g_turn)
                        dg_ov = self.db.get_decrypted_user_api_key(user_id, "deepgram")
                        sm_ov = self.db.get_decrypted_user_api_key(user_id, "smallest")
                        async for g_chunk in self.tts.synthesize_chunks(
                            greeting,
                            voice_id=settings.get("voice_id", "male-calm"),
                            language=lang,
                            deepgram_api_key=dg_ov,
                            smallest_api_key=sm_ov,
                            skip_external=False,
                        ):
                            if g_chunk.get("provider_audio") and g_chunk.get("pcm16_16k"):
                                await self._send_telephony_audio(call_id, g_chunk["pcm16_16k"])
                elif ev == "media":
                    if not call_rec:
                        continue
                    media = pkt.get("media", {})
                    payload_b64 = media.get("payload", "")
                    if not payload_b64:
                        continue
                    raw_audio = base64.b64decode(payload_b64)
                    default_ct = getattr(prov, "media_encoding", "audio/x-mulaw")
                    pcm16 = normalize_inbound_audio(raw_audio, media.get("contentType") or default_ct)
                    v = vad.process_frame(pcm16)
                    if v["rms"] > 0.01:
                        await self.emit_audio_level(user_id=user_id, call_id=call_id, inbound=float(v["rms"]))
                    if v["barge_in_detected"]:
                        ctrl = self._barge_in.get(call_id)
                        if ctrl and ctrl.active_handle:
                            await self.interrupt_session(user_id=user_id, call_id=call_id)
                    if v["in_utterance"]:
                        utterance_buf.extend(pcm16)
                    if v["turn_ended"] and utterance_buf:
                        audio_bytes = bytes(utterance_buf)
                        utterance_buf.clear()
                        stt_res = await self.stt.transcribe_pcm16(
                            audio_bytes,
                            language=self._sessions.get(call_id, CallSessionMemory(call_id, user_id)).language,
                            deepgram_api_key=self.db.get_decrypted_user_api_key(user_id, "deepgram"),
                            smallest_api_key=self.db.get_decrypted_user_api_key(user_id, "smallest"),
                        )
                        if stt_res.get("ok") and stt_res.get("text"):
                            await self.process_caller_turn(user_id=user_id, call_id=call_id, caller_text=stt_res["text"])
                elif ev == "stop":
                    break
        except Exception as e:
            logger.info("Media stream closed (%s): %s", call_id, e)
        finally:
            if call_id:
                self._media_sockets.pop(call_id, None)
            if call_rec and user_id and call_id:
                await self.end_session(user_id=user_id, call_id=call_id, disconnect_reason="media_disconnect", await_report=True)

    async def _send_telephony_audio(self, call_id: str, pcm16_16k: bytes) -> None:
        entry = self._media_sockets.get(call_id)
        if not entry:
            return
        ws, prov, stream_id = entry
        encoded = encode_outbound_audio(pcm16_16k, getattr(prov, "media_encoding", "audio/x-mulaw"))
        if not encoded:
            return
        if prov.name == "exotel":
            # Exotel AgentStream expects 320-byte multiples (~3.2 KB recommended chunk size)
            rem = len(encoded) % 320
            if rem:
                encoded = encoded + (b"\x00" * (320 - rem))
            chunk_size = 3200
            for off in range(0, len(encoded), chunk_size):
                try:
                    await ws.send_json(prov.format_outbound_media(encoded[off:off + chunk_size], stream_id))
                except Exception:
                    break
            return
        try:
            await ws.send_json(prov.format_outbound_media(encoded, stream_id))
        except Exception:
            pass

    async def _flush_telephony_audio(self, call_id: str) -> None:
        entry = self._media_sockets.get(call_id)
        if not entry:
            return
        ws, prov, stream_id = entry
        try:
            await ws.send_json(prov.format_clear_audio(stream_id))
        except Exception:
            pass
