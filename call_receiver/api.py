"""
OMNITRIX AI Call Receiver — FastAPI HTTP & WebSocket API Contracts.
Enforces tenant auth via trusted Express proxy headers (X-Omnitrix-User-Id + secret),
validates all payloads with Pydantic, enforces rate limits, and authenticates telephony webhooks.
"""
from __future__ import annotations

import json
import time
from collections import defaultdict
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field

from call_receiver.config import RATE_LIMIT_RPM
from call_receiver.database import CallReceiverDatabase, get_db
from call_receiver.services.call_manager import CallManager
from call_receiver.services.permissions import verify_internal_proxy_secret
from call_receiver.services.usage import QuotaExceededError

router = APIRouter()

_manager: CallManager | None = None
_rate_buckets: dict[str, list[float]] = defaultdict(list)


def get_manager() -> CallManager:
    global _manager
    if _manager is None:
        _manager = CallManager(get_db())
    return _manager


def require_tenant(
    request: Request,
    x_omnitrix_user_id: str | None = Header(default=None),
    x_omnitrix_user_name: str | None = Header(default="Owner"),
    x_omnitrix_internal_secret: str | None = Header(default=None),
) -> tuple[str, str]:
    if not verify_internal_proxy_secret(x_omnitrix_internal_secret):
        raise HTTPException(status_code=403, detail="Invalid internal proxy credential.")
    if not x_omnitrix_user_id or not x_omnitrix_user_id.strip():
        raise HTTPException(status_code=401, detail="Authenticated OMNITRIX operator required.")
    uid = x_omnitrix_user_id.strip()[:128]
    try:
        base_rpm = max(120, int(get_db().get_quota(uid).get("rate_limit_rpm") or RATE_LIMIT_RPM))
    except Exception:
        base_rpm = RATE_LIMIT_RPM
    is_read = request.method.upper() in {"GET", "HEAD"}
    bucket_key = f"{uid}:{'read' if is_read else 'write'}"
    rpm_limit = base_rpm * 3 if is_read else base_rpm
    now = time.monotonic()
    bucket = [t for t in _rate_buckets[bucket_key] if now - t < 60.0]
    if len(bucket) >= rpm_limit:
        raise HTTPException(status_code=429, detail="Rate limit exceeded. Slow down briefly.")
    bucket.append(now)
    _rate_buckets[bucket_key] = bucket
    return uid, (x_omnitrix_user_name or "Owner").strip()[:100]


# ── Pydantic Request Contracts ──
class SettingsPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    activation_mode: str | None = Field(default=None, pattern="^(manual|always_active|busy|unanswered|scheduled|dnd|unknown_caller|custom)$")
    owner_name: str | None = Field(default=None, min_length=1, max_length=100)
    greeting: str | None = Field(default=None, min_length=5, max_length=500)
    persona: str | None = Field(default=None, pattern="^(assistant|receptionist|screener|custom)$")
    custom_instructions: str | None = Field(default=None, max_length=2000)
    primary_language: str | None = Field(default=None, pattern="^(en|hi|te|mixed)$")
    auto_detect_language: bool | None = None
    voice_id: str | None = Field(default=None, max_length=64)
    schedule_timezone: str | None = Field(default=None, max_length=64)
    schedule_start: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    schedule_end: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    recording_consent_required: bool | None = None
    allow_recording: bool | None = None
    allow_transcript: bool | None = None
    allow_transfer: bool | None = None
    transfer_number: str | None = Field(default=None, max_length=32)
    retention_days: int | None = Field(default=None, ge=1, le=3650)
    notify_in_app: bool | None = None
    notify_webhook: bool | None = None
    notify_webhook_url: str | None = Field(default=None, max_length=500)
    auto_summary: bool | None = None
    conversation_tone: str | None = Field(default=None, pattern="^(calm_professional|warm_friendly|concise_executive)$")
    owner_available: bool | None = None
    urgent_handling: str | None = Field(default=None, pattern="^(notify_immediately|transfer_if_allowed|standard)$")
    spam_handling: str | None = Field(default=None, pattern="^(screen_and_log|polite_decline|block_silently)$")
    business_personal_mode: str | None = Field(default=None, pattern="^(balanced|business_first|personal_friendly)$")
    callback_preference: str | None = Field(default=None, pattern="^(ask_preferred_time|always_promise_callback|no_callback_promise)$")
    summary_detail_level: str | None = Field(default=None, pattern="^(concise|detailed)$")


class RouteInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    phone_number: str = Field(min_length=4, max_length=24)
    provider: str = Field(default="plivo", pattern="^(plivo|exotel)$")
    label: str = Field(default="Primary Line", max_length=80)


class KnowledgeInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=2, max_length=160)
    content: str = Field(min_length=2, max_length=4000)
    category: str = Field(default="faq", max_length=48)
    shareable: bool = True


class RuleInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=120)
    condition_type: str = Field(pattern="^(number|unknown_caller|keyword|always)$")
    condition_value: str = Field(default="", max_length=160)
    action: str = Field(default="answer", pattern="^(answer|block|transfer|screen)$")
    priority_override: str = Field(default="", max_length=32)
    enabled: bool = True


class ContactInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    phone_number: str = Field(min_length=3, max_length=24)
    name: str = Field(default="", max_length=100)
    relationship: str = Field(default="unknown", max_length=60)
    trust_level: str = Field(default="standard", pattern="^(trusted|standard|blocked)$")
    preferred_language: str = Field(default="en", max_length=16)
    notes: str = Field(default="", max_length=500)


class ReportCorrectionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    caller_name: str | None = Field(default=None, max_length=100)
    organization: str | None = Field(default=None, max_length=120)
    relationship: str | None = Field(default=None, max_length=60)
    category: str | None = Field(default=None, max_length=48)
    priority: str | None = Field(default=None, pattern="^(critical|high|medium|low|suspected_spam)$")
    quick_summary: str | None = Field(default=None, max_length=500)
    detailed_summary: str | None = Field(default=None, max_length=2000)
    callback_time: str | None = Field(default=None, max_length=120)


class TestSessionStart(BaseModel):
    model_config = ConfigDict(extra="forbid")
    caller_number: str = Field(default="+910000000000", max_length=24)
    caller_name: str | None = Field(default=None, max_length=100)
    language: str | None = Field(default=None, pattern="^en$")


class TestTurnInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=1, max_length=2000)
    is_partial: bool = False


class AudioLevelInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    inbound: float = Field(default=0.0, ge=0.0, le=1.0)
    outbound: float = Field(default=0.0, ge=0.0, le=1.0)


class ConnectionModeInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    connection_mode: str = Field(pattern="^(browser_voice|simulation|virtual_number|forwarding)$")
    selected_provider: str | None = Field(default=None, pattern="^(plivo|exotel)$")


class MobileStartInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mobile_number: str = Field(min_length=8, max_length=24)
    country_code: str = Field(default="+91", min_length=1, max_length=6)
    use_dev_mode: bool = False


class MobileVerifyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class KycSubmitInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    entity_type: str = Field(pattern="^(individual|business)$")
    country: str = Field(min_length=2, max_length=2)
    full_name: str = Field(min_length=2, max_length=120)
    document_reference: str = Field(min_length=4, max_length=64)
    accepted_telecom_terms: bool = False


class ForwardingConfigInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    carrier: str = Field(default="airtel", max_length=32)
    forwarding_mode: str = Field(default="unanswered", pattern="^(unconditional|busy|unanswered|unreachable)$")
    forwarding_verified: bool | None = None
    trial_caller_verified: bool | None = None


class ProvisionNumberInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: str | None = Field(default=None, pattern="^(plivo|exotel)$")
    country_iso: str = Field(default="US", min_length=2, max_length=2)
    number_pattern: str = Field(default="", max_length=16)


class QuotaPatchInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan_tier: str | None = Field(default=None, pattern="^(starter|pro|enterprise)$")
    monthly_call_minutes_limit: int | None = Field(default=None, ge=5, le=100000)
    daily_calls_limit: int | None = Field(default=None, ge=1, le=50000)
    max_concurrent_calls: int | None = Field(default=None, ge=1, le=50)
    monthly_spend_limit_usd: float | None = Field(default=None, ge=0.0, le=10000.0)
    rate_limit_rpm: int | None = Field(default=None, ge=10, le=600)
    billing_authorized: bool | None = None


class ByokKeyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: str = Field(pattern="^(gemini|openai|groq|deepgram|smallest|plivo|exotel)$")
    secret_key: str = Field(min_length=8, max_length=512)


# ── Status, Activation, Settings, Analytics ──
@router.get("/health")
async def health():
    mgr = get_manager()
    return {
        "status": "ok",
        "service": "call-receiver",
        "readiness": mgr.get_snapshot_for_user("health-check")["readiness"],
    }


@router.get("/status")
async def get_status(
    after_seq: int = Query(default=0, ge=0),
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, uname = tenant
    mgr = get_manager()
    snap = mgr.get_snapshot_for_user(uid, after_seq=after_seq, owner_name_hint=uname)
    snap["analytics"] = mgr.db.get_analytics(uid)
    snap["routes"] = mgr.db.list_routes(uid)
    return snap


@router.patch("/settings")
async def patch_settings(
    patch: SettingsPatch,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, uname = tenant
    mgr = get_manager()
    mgr.db.get_settings(uid, owner_name_hint=uname)
    data = patch.model_dump(exclude_none=True)
    if data.get("transfer_number"):
        prov = mgr.db.get_provisioning(uid)
        tx_digits = "".join(c for c in data["transfer_number"] if c.isdigit())[-10:]
        for own_num in (prov.get("mobile_number"), prov.get("provisioned_number")):
            own_digits = "".join(c for c in (own_num or "") if c.isdigit())[-10:]
            if tx_digits and own_digits and tx_digits == own_digits:
                raise HTTPException(
                    status_code=400,
                    detail="Forwarding loop blocked: transfer number cannot match your connected mobile or assigned AI forwarding number.",
                )
    updated = mgr.db.update_settings(uid, data)
    return {"settings": updated, "snapshot": mgr.get_snapshot_for_user(uid, owner_name_hint=uname)}


@router.post("/activate")
async def activate_agent(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, uname = tenant
    return await get_manager().set_agent_enabled(uid, True, owner_name_hint=uname)


@router.post("/deactivate")
async def deactivate_agent(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, uname = tenant
    return await get_manager().set_agent_enabled(uid, False, owner_name_hint=uname)


# ── Call Logs & Reports ──
@router.get("/calls")
async def list_calls(
    search: str = Query(default="", max_length=120),
    priority: str = Query(default="", max_length=32),
    category: str = Query(default="", max_length=32),
    outcome: str = Query(default="", max_length=32),
    call_source: str = Query(default="", max_length=32),
    include_test: bool = Query(default=True),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    return get_db().list_calls(
        uid,
        search=search,
        priority=priority,
        category=category,
        outcome=outcome,
        call_source=call_source,
        include_test=include_test,
        limit=limit,
        offset=offset,
    )


@router.get("/calls/{call_id}")
async def get_call_detail(call_id: str, tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    db = get_db()
    call_rec = db.get_call(uid, call_id)
    if not call_rec:
        raise HTTPException(status_code=404, detail="Call not found.")
    return {
        "call": call_rec,
        "turns": db.get_turns(uid, call_id),
        "report": db.get_report(uid, call_id),
    }


@router.get("/calls/{call_id}/report")
async def get_call_report(call_id: str, tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    rep = get_db().get_report(uid, call_id)
    if not rep:
        raise HTTPException(status_code=404, detail="Call report not found.")
    return rep


@router.patch("/calls/{call_id}/report")
async def correct_call_report(
    call_id: str,
    body: ReportCorrectionInput,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    updated = get_db().apply_report_correction(uid, call_id, body.model_dump(exclude_none=True))
    if not updated:
        raise HTTPException(status_code=404, detail="Call report not found.")
    return updated


@router.delete("/calls/{call_id}")
async def delete_call(call_id: str, tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    deleted = get_db().delete_call(uid, call_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Call not found.")
    get_db().log_consent_audit(uid, "call_deleted", f"Owner deleted call {call_id}", call_id=call_id)
    return {"deleted": True, "call_id": call_id}


@router.post("/privacy/purge")
async def purge_old_calls(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    db = get_db()
    s = db.get_settings(uid)
    purged = db.purge_expired_calls(uid, int(s.get("retention_days", 30)))
    return {"purged": purged}


# ── Telephony Routes, Knowledge Base, Rules, Contacts, Notifications ──
@router.get("/routes")
async def list_routes(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return {"items": get_db().list_routes(uid)}


@router.post("/routes")
async def add_route(body: RouteInput, tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    try:
        return get_db().upsert_route(uid, body.phone_number, body.provider, body.label)
    except PermissionError as e:
        raise HTTPException(status_code=409, detail=str(e))


@router.delete("/routes/{route_id}")
async def remove_route(route_id: str, tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    if not get_db().delete_route(uid, route_id):
        raise HTTPException(status_code=404, detail="Telephony route not found.")
    return {"deleted": True}


# ── Multi-Tenant SaaS Onboarding, Usage & Optional BYOK Keys ──
@router.get("/onboarding/state")
async def get_onboarding_state(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return get_manager().provisioning.evaluate_gates(uid)


@router.post("/onboarding/connection-mode")
async def set_onboarding_mode(
    body: ConnectionModeInput,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    try:
        return get_manager().provisioning.select_connection_mode(uid, body.connection_mode, body.selected_provider)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/onboarding/mobile/start")
async def start_mobile_otp(
    body: MobileStartInput,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    try:
        return await get_manager().provisioning.start_mobile_verification(
            uid,
            body.mobile_number,
            country_code=body.country_code,
            use_dev_mode=body.use_dev_mode,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/onboarding/mobile/verify")
async def verify_mobile_otp(
    body: MobileVerifyInput,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    try:
        return get_manager().provisioning.confirm_mobile_verification(uid, body.code)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/onboarding/mobile/disconnect")
async def disconnect_mobile_phone(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return get_manager().provisioning.disconnect_mobile(uid)


@router.post("/onboarding/kyc")
async def submit_onboarding_kyc(
    body: KycSubmitInput,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    try:
        return get_manager().provisioning.submit_kyc(
            uid,
            entity_type=body.entity_type,
            country=body.country,
            full_name=body.full_name,
            document_reference=body.document_reference,
            accepted_telecom_terms=body.accepted_telecom_terms,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/onboarding/forwarding")
async def configure_onboarding_forwarding(
    body: ForwardingConfigInput,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    try:
        return get_manager().provisioning.configure_forwarding(
            uid,
            body.carrier,
            forwarding_mode=body.forwarding_mode,
            forwarding_verified=body.forwarding_verified,
            trial_caller_verified=body.trial_caller_verified,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/onboarding/forwarding/test")
async def test_onboarding_forwarding(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return await get_manager().provisioning.test_forwarding_connection(uid)


@router.post("/onboarding/provision")
async def provision_virtual_number(
    body: ProvisionNumberInput | None = None,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    payload = body or ProvisionNumberInput()
    try:
        return await get_manager().provisioning.provision_virtual_number(
            uid,
            provider=payload.provider,
            country_iso=payload.country_iso,
            number_pattern=payload.number_pattern,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/usage")
async def get_usage_and_quota(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return get_manager().usage.get_tenant_usage_overview(uid)


@router.patch("/quota")
async def patch_quota(
    body: QuotaPatchInput,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    db = get_db()
    patch = body.model_dump(exclude_none=True)
    if patch.get("billing_authorized") is True:
        db.log_consent_audit(uid, "billing_authorized", "Operator authorized virtual number billing charges.")
    db.update_quota(uid, patch)
    return get_manager().usage.get_tenant_usage_overview(uid)


@router.get("/byok")
async def list_byok_keys(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return {"items": get_db().list_user_api_keys(uid)}


@router.post("/byok")
async def upsert_byok_key(
    body: ByokKeyInput,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    return get_db().upsert_user_api_key(uid, body.provider, body.secret_key)


@router.delete("/byok/{provider}")
async def delete_byok_key(
    provider: str,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    if not get_db().delete_user_api_key(uid, provider):
        raise HTTPException(status_code=404, detail="BYOK key not found.")
    return {"deleted": True}


@router.get("/knowledge")
async def list_knowledge(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return {"items": get_db().list_knowledge(uid)}


@router.post("/knowledge")
async def create_knowledge(body: KnowledgeInput, tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return get_db().create_knowledge(uid, body.model_dump())


@router.delete("/knowledge/{item_id}")
async def remove_knowledge(item_id: str, tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    if not get_db().delete_knowledge(uid, item_id):
        raise HTTPException(status_code=404, detail="Knowledge item not found.")
    return {"deleted": True}


@router.get("/rules")
async def list_rules(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return {"items": get_db().list_rules(uid)}


@router.post("/rules")
async def create_rule(body: RuleInput, tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return get_db().create_rule(uid, body.model_dump())


@router.delete("/rules/{rule_id}")
async def remove_rule(rule_id: str, tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    if not get_db().delete_rule(uid, rule_id):
        raise HTTPException(status_code=404, detail="Rule not found.")
    return {"deleted": True}


@router.get("/contacts")
async def list_contacts(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return {"items": get_db().list_contacts(uid)}


@router.post("/contacts")
async def upsert_contact(body: ContactInput, tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return get_db().upsert_contact(uid, body.model_dump())


@router.delete("/contacts/{contact_id}")
async def remove_contact(contact_id: str, tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    if not get_db().delete_contact(uid, contact_id):
        raise HTTPException(status_code=404, detail="Contact not found.")
    return {"deleted": True}


@router.get("/notifications")
async def list_notifications(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return {"items": get_db().list_notifications(uid)}


@router.get("/analytics")
async def get_analytics(tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return get_db().get_analytics(uid)


# ── Browser Test Mode API (Explicitly labeled test data, independent of carrier) ──
@router.post("/test/session")
async def start_test_session(
    body: TestSessionStart | None = None,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, uname = tenant
    payload = body or TestSessionStart()
    try:
        return await get_manager().start_test_session(
            user_id=uid,
            caller_number=payload.caller_number,
            caller_name=payload.caller_name,
            owner_name_hint=uname,
            language=payload.language,
        )
    except QuotaExceededError as e:
        raise HTTPException(status_code=429, detail=e.reason)


@router.post("/test/session/{call_id}/turn")
async def submit_test_turn(
    call_id: str,
    body: TestTurnInput,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    try:
        return await get_manager().process_caller_turn(
            user_id=uid,
            call_id=call_id,
            caller_text=body.text,
            is_partial=body.is_partial,
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/test/session/{call_id}/interrupt")
async def interrupt_test_session(call_id: str, tenant: tuple[str, str] = Depends(require_tenant)):
    uid, _ = tenant
    return await get_manager().interrupt_session(user_id=uid, call_id=call_id)


@router.post("/test/session/{call_id}/audio")
async def push_test_audio_level(
    call_id: str,
    body: AudioLevelInput,
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    return await get_manager().emit_audio_level(user_id=uid, call_id=call_id, inbound=body.inbound, outbound=body.outbound)


@router.post("/test/session/{call_id}/end")
async def end_test_session(
    call_id: str,
    partial: bool = Query(default=False),
    tenant: tuple[str, str] = Depends(require_tenant),
):
    uid, _ = tenant
    try:
        return await get_manager().end_session(user_id=uid, call_id=call_id, disconnect_reason="test_ended", partial=partial, await_report=True)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


# ── Telephony Provider Webhooks & Bidirectional Audio WS ──
async def _parse_webhook_params(request: Request) -> dict[str, Any]:
    merged: dict[str, Any] = dict(request.query_params)
    if request.method.upper() == "GET":
        return merged
    ct = (request.headers.get("content-type") or "").lower()
    if "application/json" in ct:
        try:
            data = await request.json()
            if isinstance(data, dict):
                merged.update(data)
        except Exception:
            pass
        return merged
    try:
        form = await request.form()
        merged.update(dict(form))
    except Exception:
        pass
    return merged


def _external_webhook_url(request: Request) -> str:
    fwd_host = request.headers.get("x-forwarded-host")
    fwd_proto = request.headers.get("x-forwarded-proto") or "https"
    if fwd_host:
        qs = f"?{request.url.query}" if request.url.query else ""
        return f"{fwd_proto}://{fwd_host}{request.url.path}{qs}"
    return str(request.url)


@router.api_route("/telephony/inbound", methods=["GET", "POST"])
async def telephony_inbound(
    request: Request,
    provider: str = Query(default="plivo"),
    format: str = Query(default="xml"),
):
    params = await _parse_webhook_params(request)
    if format.lower() in {"json", "voicebot"}:
        status_code, payload = await get_manager().handle_inbound_voicebot_json(
            provider_name=provider,
            full_url=_external_webhook_url(request),
            headers=dict(request.headers),
            params=params,
        )
        return Response(content=json.dumps(payload), status_code=status_code, media_type="application/json")
    status_code, xml_body = await get_manager().handle_inbound_webhook(
        provider_name=provider,
        full_url=_external_webhook_url(request),
        headers=dict(request.headers),
        params=params,
    )
    return Response(content=xml_body, status_code=status_code, media_type="application/xml")


@router.api_route("/telephony/exotel/voicebot", methods=["GET", "POST"])
async def telephony_exotel_voicebot(request: Request):
    params = await _parse_webhook_params(request)
    status_code, payload = await get_manager().handle_inbound_voicebot_json(
        provider_name="exotel",
        full_url=_external_webhook_url(request),
        headers=dict(request.headers),
        params=params,
    )
    return Response(content=json.dumps(payload), status_code=status_code, media_type="application/json")


@router.api_route("/telephony/events", methods=["GET", "POST"])
async def telephony_events(request: Request, provider: str = Query(default="plivo")):
    params = await _parse_webhook_params(request)
    res = await get_manager().handle_telephony_event(
        provider_name=provider,
        full_url=_external_webhook_url(request),
        headers=dict(request.headers),
        params=params,
    )
    if res.get("status_code") == 403:
        raise HTTPException(status_code=403, detail="Invalid provider webhook signature.")
    return res


@router.websocket("/telephony/media/{provider}")
async def telephony_media_ws(
    ws: WebSocket,
    provider: str,
    call_id: str = Query(default=""),
    token: str = Query(default=""),
    to: str = Query(default=""),
    caller: str = Query(default="", alias="from"),
):
    from call_receiver.services.permissions import verify_test_webhook_token
    mgr = get_manager()
    direct_static_ok = (not call_id) and verify_test_webhook_token(token)
    if not direct_static_ok and not mgr.verify_media_stream_token(call_id, token):
        await ws.close(code=1008)
        return
    await ws.accept()
    await mgr.handle_media_ws(ws, provider, call_id, fallback_to=to, fallback_caller=caller)


@router.websocket("/events")
async def ui_events_ws(
    ws: WebSocket,
    after_seq: int = Query(default=0, ge=0),
):
    uid = (ws.headers.get("x-omnitrix-user-id") or "").strip()
    secret = ws.headers.get("x-omnitrix-internal-secret")
    if not uid or not verify_internal_proxy_secret(secret):
        await ws.close(code=1008)
        return
    mgr = get_manager()
    await ws.accept()
    mgr.register_ui_socket(uid, ws)
    try:
        snap = mgr.get_snapshot_for_user(uid, after_seq=after_seq)
        await ws.send_json({"type": "snapshot", "session_id": (snap.get("active_call") or {}).get("call_id", ""), "sequence": snap["sequence"], "timestamp": "", "data": snap})
        while True:
            msg = await ws.receive_text()
            if msg == "ping":
                await ws.send_text("pong")
    except WebSocketDisconnect:
        pass
    finally:
        mgr.unregister_ui_socket(uid, ws)
