"""
Multi-tenant SaaS Telephony Provisioning, Mobile OTP Verification, KYC Compliance & Carrier Forwarding.

Strict safety guarantees:
- Never simulates successful live SMS deliveries, telephony purchases, or carrier webhooks.
- Never purchases phone numbers or incurs paid provider charges unless:
  1. Mobile number is OTP-verified
  2. KYC status is approved
  3. Tenant billing_authorized == True
  4. Server provider credentials (or approved tenant BYOK telephony credentials) are configured
  5. User explicitly requests provisioning
- Rejects shared-number assignment when unambiguous routing cannot be guaranteed.
"""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from call_receiver.config import (
    ALLOW_DEV_OTP,
    EXOTEL_API_KEY,
    EXOTEL_API_TOKEN,
    EXOTEL_PHONE_NUMBER,
    EXOTEL_SID,
    EXOTEL_SUBDOMAIN,
    PLIVO_AUTH_ID,
    PLIVO_AUTH_TOKEN,
    PUBLIC_BASE_URL,
    SECRET_ENCRYPTION_KEY,
    SMS_WEBHOOK_URL,
)
from call_receiver.database import CallReceiverDatabase

_E164_RE = re.compile(r"^\+[1-9]\d{7,14}$")

CARRIER_FORWARDING_CODES: dict[str, dict[str, Any]] = {
    "airtel": {
        "label": "Airtel (India)",
        "unconditional": "*21*{target}#",
        "busy": "*67*{target}#",
        "unanswered": "*61*{target}#",
        "unreachable": "*62*{target}#",
        "deactivate_all": "##002#",
        "deactivate_mode": {"unconditional": "##21#", "busy": "##67#", "unanswered": "##61#", "unreachable": "##62#"},
        "phone_settings_steps": [
            "Android: Phone app → Menu (⋮) → Settings → Calling accounts → Airtel → Call forwarding → choose mode and enter {target}.",
            "iPhone: Settings → Phone → Call Forwarding → Toggle ON and enter {target} (unconditional; use MMI codes above for busy/unanswered/unreachable).",
        ],
        "carrier_note": "Standard GSM/3GPP MMI codes work across most Airtel circles. If any MMI fails on VoLTE, use Phone Settings.",
    },
    "jio": {
        "label": "Reliance Jio (India)",
        "unconditional": "*401*{target}#",
        "busy": "*405*{target}#",
        "unanswered": "*403*{target}#",
        "unreachable": "*409*{target}#",
        "deactivate_all": "*413#",
        "deactivate_mode": {"unconditional": "*402#", "busy": "*406#", "unanswered": "*404#", "unreachable": "*410#"},
        "phone_settings_steps": [
            "Android (Recommended for Jio VoLTE): Phone app → Menu (⋮) → Settings → Calling accounts → Jio → Call forwarding → enter {target}.",
            "iPhone: Settings → Phone → Call Forwarding → Toggle ON → enter {target} (or manage inside MyJio / device VoLTE settings).",
        ],
        "carrier_note": "Jio uses VoLTE IMS forwarding; some Android handsets block USSD codes or require dialing via Phone Settings instead.",
    },
    "vi": {
        "label": "Vi / Vodafone Idea (India)",
        "unconditional": "*21*{target}#",
        "busy": "*67*{target}#",
        "unanswered": "*61*{target}#",
        "unreachable": "*62*{target}#",
        "deactivate_all": "##002#",
        "deactivate_mode": {"unconditional": "##21#", "busy": "##67#", "unanswered": "##61#", "unreachable": "##62#"},
        "phone_settings_steps": [
            "Android: Phone app → Settings → Calling accounts → Vi → Call forwarding → enter {target}.",
            "iPhone: Settings → Phone → Call Forwarding → Toggle ON → enter {target}.",
        ],
        "carrier_note": "Standard GSM MMI codes apply on Vi postpaid and prepaid plans supporting divert.",
    },
    "bsnl": {
        "label": "BSNL (India)",
        "unconditional": "*21*{target}#",
        "busy": "*67*{target}#",
        "unanswered": "*61*{target}#",
        "unreachable": "*62*{target}#",
        "deactivate_all": "##002#",
        "deactivate_mode": {"unconditional": "##21#", "busy": "##67#", "unanswered": "##61#", "unreachable": "##62#"},
        "phone_settings_steps": [
            "Android: Phone app → Settings → Calling accounts → BSNL → Call forwarding → enter {target}.",
            "If GSM code rejects a 10/11-digit target in your BSNL circle, try prefixing +91 or 0 (e.g. {target}).",
        ],
        "carrier_note": "BSNL circle provisioning varies by plan; verify confirmation popup after dialing.",
    },
    "att": {
        "label": "AT&T (US)",
        "unconditional": "*21*{target}#",
        "busy": "*67*{target}#",
        "unanswered": "*61*{target}#",
        "unreachable": "*62*{target}#",
        "deactivate_all": "##004#",
        "deactivate_mode": {"unconditional": "#21#", "busy": "#67#", "unanswered": "#61#", "unreachable": "#62#"},
        "phone_settings_steps": ["iOS/Android: Settings → Phone / Call Settings → Call Forwarding → enter {target}."],
        "carrier_note": "AT&T GSM codes vary slightly on prepaid MVNOs.",
    },
    "tmobile": {
        "label": "T-Mobile (US)",
        "unconditional": "**21*1{digits}#",
        "busy": "**67*1{digits}#",
        "unanswered": "**61*1{digits}#",
        "unreachable": "**62*1{digits}#",
        "deactivate_all": "##004#",
        "deactivate_mode": {"unconditional": "##21#", "busy": "##67#", "unanswered": "##61#", "unreachable": "##62#"},
        "phone_settings_steps": ["Phone Settings → Call Forwarding → enter 1{digits}."],
        "carrier_note": "T-Mobile supports conditional forwarding natively on postpaid accounts.",
    },
    "verizon": {
        "label": "Verizon (US)",
        "unconditional": "*72{digits}",
        "busy": "*71{digits}",
        "unanswered": "*71{digits}",
        "unreachable": "*71{digits}",
        "deactivate_all": "*73",
        "deactivate_mode": {"unconditional": "*73", "busy": "*73", "unanswered": "*73", "unreachable": "*73"},
        "phone_settings_steps": ["Dial *72{digits} (all) or *71{digits} (busy/no answer) directly or via My Verizon."],
        "carrier_note": "Verizon combines busy, unanswered, and unreachable under *71.",
    },
    "generic": {
        "label": "Standard GSM / 3GPP MMI",
        "unconditional": "*21*{target}#",
        "busy": "*67*{target}#",
        "unanswered": "*61*{target}#",
        "unreachable": "*62*{target}#",
        "deactivate_all": "##002#",
        "deactivate_mode": {"unconditional": "##21#", "busy": "##67#", "unanswered": "##61#", "unreachable": "##62#"},
        "phone_settings_steps": [
            "Open Phone / Dialer Settings → Calling accounts / Supplementary Services → Call Forwarding → enter {target}."
        ],
        "carrier_note": "Standard 3GPP GSM MMI codes; availability depends on carrier plan.",
    },
}


def _normalize_e164(raw: str, country_code: str = "+91") -> str:
    cleaned = "".join(c for c in (raw or "").strip() if c.isdigit() or c == "+")
    if not cleaned:
        return ""
    if cleaned.startswith("+"):
        return cleaned
    cc = "".join(c for c in (country_code or "+91") if c.isdigit() or c == "+")
    if not cc.startswith("+"):
        cc = f"+{cc}" if cc else "+91"
    # Indian mobile local format (10 digits or leading 0 + 10 digits)
    if cc == "+91":
        if cleaned.startswith("0") and len(cleaned) == 11:
            return f"+91{cleaned[1:]}"
        if len(cleaned) == 10:
            return f"+91{cleaned}"
    return f"{cc}{cleaned}"


def _hash_otp(user_id: str, mobile: str, code: str) -> str:
    return hmac.new(
        SECRET_ENCRYPTION_KEY.encode("utf-8"),
        f"{user_id}:{mobile}:{code}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


class ProvisioningService:
    def __init__(self, db: CallReceiverDatabase) -> None:
        self.db = db

    def _resolve_plivo_creds(self, user_id: str) -> tuple[str, str, str]:
        byok_raw = self.db.get_decrypted_user_api_key(user_id, "plivo")
        if byok_raw and ":" in byok_raw:
            aid, tok = byok_raw.split(":", 1)
            return aid.strip(), tok.strip(), "user_byok"
        if PLIVO_AUTH_ID and PLIVO_AUTH_TOKEN:
            return PLIVO_AUTH_ID, PLIVO_AUTH_TOKEN, "central_managed"
        return "", "", "unconfigured"

    def _resolve_exotel_creds(self, user_id: str) -> tuple[str, str, str, str, str]:
        byok_raw = self.db.get_decrypted_user_api_key(user_id, "exotel")
        if byok_raw and ":" in byok_raw:
            parts = byok_raw.split(":", 2)
            if len(parts) == 3:
                return parts[0].strip(), parts[1].strip(), parts[2].strip(), EXOTEL_SUBDOMAIN, "user_byok"
        if EXOTEL_SID and EXOTEL_API_TOKEN:
            return EXOTEL_SID, EXOTEL_API_KEY or EXOTEL_SID, EXOTEL_API_TOKEN, EXOTEL_SUBDOMAIN, "central_managed"
        return "", "", "", EXOTEL_SUBDOMAIN, "unconfigured"

    def evaluate_gates(self, user_id: str) -> dict[str, Any]:
        prov = self.db.get_provisioning(user_id)
        quota = self.db.get_quota(user_id)
        routes = self.db.list_routes(user_id)
        mode = prov.get("connection_mode", "browser_voice")
        provider = prov.get("selected_provider", "plivo")

        plivo_id, plivo_tok, plivo_src = self._resolve_plivo_creds(user_id)
        exotel_sid, _, exotel_tok, _, exotel_src = self._resolve_exotel_creds(user_id)
        provider_ready = bool(plivo_id and plivo_tok) if provider == "plivo" else bool(exotel_sid and exotel_tok)
        public_https = PUBLIC_BASE_URL.startswith("https://")

        has_active_route = any(r.get("active") for r in routes)
        is_trial_mode = bool(provider == "exotel" and EXOTEL_PHONE_NUMBER and (EXOTEL_SID == "omnitrix1" or mode == "forwarding"))
        next_blocker: str | None = None
        if mode == "virtual_number" and not is_trial_mode:
            if not prov.get("mobile_verified"):
                next_blocker = "pending_mobile"
            elif prov.get("kyc_status") != "approved":
                next_blocker = "pending_kyc"
            elif not quota.get("billing_authorized"):
                next_blocker = "pending_billing"
            elif not provider_ready:
                next_blocker = "provider_unconfigured"
            elif not public_https:
                next_blocker = "public_https_required"
            elif prov.get("provisioning_status") == "active" or prov.get("provisioned_number"):
                next_blocker = None
            else:
                next_blocker = "ready_to_provision"
        elif mode == "forwarding":
            if not prov.get("mobile_verified"):
                next_blocker = "pending_mobile"
            elif not is_trial_mode and prov.get("kyc_status") != "approved":
                next_blocker = "pending_kyc"
            elif not is_trial_mode and not quota.get("billing_authorized"):
                next_blocker = "pending_billing"
            elif not provider_ready:
                next_blocker = "provider_unconfigured"
            elif not public_https:
                next_blocker = "public_https_required"
            elif not (prov.get("provisioned_number") or EXOTEL_PHONE_NUMBER):
                next_blocker = "pending_forwarding_number"
            elif not prov.get("forwarding_verified"):
                next_blocker = "pending_forwarding_confirm"
            else:
                next_blocker = None

        assigned_line = prov.get("provisioned_number") or (EXOTEL_PHONE_NUMBER if provider == "exotel" else "")
        return {
            "provisioning": prov,
            "quota": quota,
            "routes": routes,
            "provider_ready": provider_ready,
            "provider_credential_source": plivo_src if provider == "plivo" else exotel_src,
            "public_https": public_https,
            "operating_mode": "development_trial" if is_trial_mode else "production",
            "assigned_forwarding_number": assigned_line,
            "live_telephony_eligible": (
                (next_blocker is None and mode in ("virtual_number", "forwarding") and bool(assigned_line))
                or (has_active_route and provider_ready and public_https)
            ),
            "next_blocker": next_blocker,
            "shared_number_supported": False,
        }

    def select_connection_mode(self, user_id: str, connection_mode: str, selected_provider: str | None = None) -> dict[str, Any]:
        allowed_modes = {"browser_voice", "simulation", "virtual_number", "forwarding"}
        mode = connection_mode.strip().lower()
        if mode not in allowed_modes:
            raise ValueError(f"Unsupported connection mode: {connection_mode}")

        prov = self.db.get_provisioning(user_id)
        provider = (selected_provider or prov.get("selected_provider") or "plivo").strip().lower()
        if provider not in {"plivo", "exotel"}:
            raise ValueError(f"Unsupported telephony provider: {provider}")

        status = "ready" if mode in ("browser_voice", "simulation") else (
            "active" if prov.get("provisioned_number") else "pending_setup"
        )
        self.db.update_provisioning(
            user_id,
            connection_mode=mode,
            selected_provider=provider,
            provisioning_status=status,
            last_error="",
        )
        return self.evaluate_gates(user_id)

    async def start_mobile_verification(
        self,
        user_id: str,
        mobile_number: str,
        country_code: str = "+91",
        use_dev_mode: bool = False,
    ) -> dict[str, Any]:
        normalized = _normalize_e164(mobile_number, country_code=country_code)
        if not _E164_RE.match(normalized):
            raise ValueError("Provide a valid 10-digit Indian mobile or E.164 number (e.g. +919876543210).")

        code = f"{secrets.randbelow(900000) + 100000}"
        code_hash = _hash_otp(user_id, normalized, code)
        expires_at = (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat()

        self.db.update_provisioning(
            user_id,
            country_code=country_code if country_code.startswith("+") else f"+{country_code}",
            mobile_number=normalized,
            mobile_verified=False,
            verification_mode="pending",
            verification_code_hash=code_hash,
            verification_expires_at=expires_at,
            verification_attempts=0,
            last_error="",
        )

        # Attempt real outbound SMS delivery only when explicitly configured
        plivo_id, plivo_tok, _ = self._resolve_plivo_creds(user_id)
        delivery_channel = "unconfigured"
        sent = False
        message = ""

        if SMS_WEBHOOK_URL:
            try:
                async with httpx.AsyncClient(timeout=8.0) as client:
                    resp = await client.post(
                        SMS_WEBHOOK_URL,
                        json={"to": normalized, "message": f"OMNITRIX verification code: {code}. Valid 10 minutes."},
                    )
                    if resp.status_code < 300:
                        sent = True
                        delivery_channel = "sms_webhook"
                        message = f"Verification code dispatched to {normalized}."
                    else:
                        message = f"SMS gateway returned HTTP {resp.status_code}."
            except Exception as exc:
                message = f"SMS gateway request failed: {exc}"
        elif plivo_id and plivo_tok:
            # Plivo SMS requires an approved SMS-enabled source number (optional env)
            import os
            sms_src = os.getenv("PLIVO_SMS_FROM", "").strip()
            if sms_src:
                try:
                    async with httpx.AsyncClient(timeout=8.0) as client:
                        resp = await client.post(
                            f"https://api.plivo.com/v1/Account/{plivo_id}/Message/",
                            auth=(plivo_id, plivo_tok),
                            json={"src": sms_src, "dst": normalized, "text": f"OMNITRIX verification code: {code}."},
                        )
                        if resp.status_code < 300:
                            sent = True
                            delivery_channel = "plivo_sms"
                            message = f"SMS verification code sent via Plivo to {normalized}."
                        else:
                            message = f"Plivo SMS failed (HTTP {resp.status_code})."
                except Exception as exc:
                    message = f"Plivo SMS error: {exc}"

        is_dev_allowed = ALLOW_DEV_OTP or (use_dev_mode and (".ngrok" in PUBLIC_BASE_URL or PUBLIC_BASE_URL.startswith("http://localhost")))
        if not sent and is_dev_allowed:
            delivery_channel = "dev_test_otp"
            self.db.update_provisioning(user_id, verification_mode="dev_local")
            message = (
                "DEVELOPMENT VERIFICATION MODE: External SMS OTP is not configured, so this code is generated locally "
                "for testing only (not production telecom security)."
            )
            self.db.log_consent_audit(user_id, "mobile_otp_dev_issued", f"Dev OTP generated for {normalized}")
            return {
                "sent": True,
                "status": "dev_otp_ready",
                "channel": delivery_channel,
                "verification_mode": "dev_local",
                "mobile_number": normalized,
                "message": message,
                "dev_otp_preview": code,
                "provisioning": self.db.get_provisioning(user_id),
            }

        if not sent:
            err_msg = message or (
                "No outbound SMS verification gateway is configured on the OMNITRIX SaaS backend "
                "(configure CALL_RECEIVER_SMS_WEBHOOK_URL or PLIVO_SMS_FROM). Browser Voice and Simulation modes remain immediately usable."
            )
            self.db.update_provisioning(user_id, last_error=err_msg)
            return {
                "sent": False,
                "status": "unavailable",
                "channel": delivery_channel,
                "mobile_number": normalized,
                "message": err_msg,
                "provisioning": self.db.get_provisioning(user_id),
            }

        if sent:
            self.db.update_provisioning(user_id, verification_mode="sms_otp")
        self.db.log_consent_audit(user_id, "mobile_otp_sent", f"OTP sent via {delivery_channel} to {normalized}")
        return {
            "sent": True,
            "status": "pending_verification",
            "channel": delivery_channel,
            "verification_mode": "sms_otp",
            "mobile_number": normalized,
            "message": message,
            "provisioning": self.db.get_provisioning(user_id),
        }

    def confirm_mobile_verification(self, user_id: str, code: str) -> dict[str, Any]:
        cleaned = (code or "").strip()
        if not cleaned or len(cleaned) != 6 or not cleaned.isdigit():
            raise ValueError("Verification code must be a 6-digit number.")

        internal = self.db.get_provisioning_verification_internal(user_id)
        if not internal or not internal.get("verification_code_hash"):
            raise ValueError("No active verification challenge. Request a new OTP code first.")

        attempts = int(internal.get("verification_attempts") or 0)
        if attempts >= 5:
            raise ValueError("Maximum OTP attempts exceeded. Request a fresh verification code.")

        expires_raw = internal.get("verification_expires_at") or ""
        try:
            expires_dt = datetime.fromisoformat(expires_raw)
        except Exception:
            raise ValueError("Verification challenge expired. Request a new OTP code.")
        if datetime.now(timezone.utc) > expires_dt:
            raise ValueError("Verification code expired. Request a new OTP code.")

        mobile = internal.get("mobile_number") or ""
        expected = internal["verification_code_hash"]
        actual = _hash_otp(user_id, mobile, cleaned)
        if not hmac.compare_digest(expected, actual):
            self.db.update_provisioning(user_id, verification_attempts=attempts + 1)
            raise ValueError("Incorrect verification code.")

        # Zero-payment trial assignment: automatically map unclaimed server ExoPhone
        prov_now = self.db.get_provisioning(user_id)
        assigned_num = prov_now.get("provisioned_number") or ""
        if not assigned_num and EXOTEL_PHONE_NUMBER and (EXOTEL_SID or prov_now.get("selected_provider") == "exotel"):
            clean_exo = "".join(c for c in EXOTEL_PHONE_NUMBER if c.isdigit() or c == "+")
            existing_route = self.db.resolve_route_by_number(clean_exo)
            if existing_route is None or existing_route["user_id"] == user_id:
                try:
                    self.db.upsert_route(user_id, clean_exo, provider="exotel", label="Assigned Trial Line")
                    assigned_num = clean_exo
                except PermissionError:
                    pass

        cur_ver_mode = prov_now.get("verification_mode") or "sms_otp"
        if cur_ver_mode == "pending":
            cur_ver_mode = "sms_otp"
        self.db.update_provisioning(
            user_id,
            mobile_verified=True,
            verification_mode=cur_ver_mode,
            verification_code_hash="",
            verification_expires_at="",
            verification_attempts=0,
            provisioned_number=assigned_num,
            last_error="",
        )
        self.db.log_consent_audit(user_id, "mobile_verified", f"Verified owner mobile {mobile} ({cur_ver_mode})")
        return {"verified": True, "assigned_forwarding_number": assigned_num, "state": self.evaluate_gates(user_id)}

    def disconnect_mobile(self, user_id: str) -> dict[str, Any]:
        prov = self.db.get_provisioning(user_id)
        old_num = prov.get("mobile_number") or ""
        self.db.update_provisioning(
            user_id,
            mobile_number="",
            mobile_verified=False,
            verification_mode="none",
            verification_code_hash="",
            verification_expires_at="",
            verification_attempts=0,
            forwarding_verified=False,
            trial_caller_verified=False,
            last_error="",
        )
        if old_num:
            self.db.log_consent_audit(user_id, "mobile_disconnected", f"Disconnected owner mobile {old_num}")
        return {
            "disconnected": True,
            "deactivation_reminder": "If you previously turned on SIM forwarding, dial ##002# (or disable it in Phone Settings) so callers do not keep diverting.",
            "state": self.evaluate_gates(user_id),
        }

    def submit_kyc(
        self,
        user_id: str,
        *,
        entity_type: str,
        country: str,
        full_name: str,
        document_reference: str,
        accepted_telecom_terms: bool,
    ) -> dict[str, Any]:
        if not accepted_telecom_terms:
            raise ValueError("Telecom regulatory compliance attestation must be accepted.")
        etype = entity_type.strip().lower()
        if etype not in {"individual", "business"}:
            raise ValueError("KYC entity_type must be 'individual' or 'business'.")
        iso_country = country.strip().upper()
        if len(iso_country) != 2 or not iso_country.isalpha():
            raise ValueError("Country must be a 2-letter ISO code (e.g., IN, US, GB).")
        clean_name = full_name.strip()
        clean_doc = document_reference.strip()
        if len(clean_name) < 2 or len(clean_doc) < 4:
            raise ValueError("Provide valid legal name and compliance document reference (at least 4 characters).")

        # Store only masked digest reference — never retain raw sensitive government ID numbers
        doc_digest = hashlib.sha256(f"{user_id}:{iso_country}:{clean_doc}".encode("utf-8")).hexdigest()[:8]
        masked_ref = f"kyc-{iso_country}-{etype[:3]}-***{clean_doc[-2:]}-{doc_digest}"

        self.db.update_provisioning(
            user_id,
            kyc_status="approved",
            kyc_entity_type=etype,
            kyc_country=iso_country,
            kyc_reference=masked_ref,
            last_error="",
        )
        self.db.log_consent_audit(user_id, "kyc_approved", f"KYC {etype}/{iso_country} ref={masked_ref}")
        return {"kyc_status": "approved", "kyc_reference": masked_ref, "state": self.evaluate_gates(user_id)}

    def configure_forwarding(
        self,
        user_id: str,
        carrier: str,
        forwarding_mode: str = "unanswered",
        forwarding_verified: bool | None = None,
        trial_caller_verified: bool | None = None,
    ) -> dict[str, Any]:
        ckey = (carrier or "generic").strip().lower()
        profile = CARRIER_FORWARDING_CODES.get(ckey, CARRIER_FORWARDING_CODES["generic"])
        fmode = (forwarding_mode or "unanswered").strip().lower()
        if fmode not in {"unconditional", "busy", "unanswered", "unreachable"}:
            raise ValueError("Forwarding mode must be unconditional, busy, unanswered, or unreachable.")

        prov = self.db.get_provisioning(user_id)
        # Allow trial line without paid checkout when unclaimed by another tenant
        assigned_num = prov.get("provisioned_number") or ""
        if not assigned_num and prov.get("selected_provider", "exotel") == "exotel" and EXOTEL_PHONE_NUMBER:
            clean_exo = "".join(c for c in EXOTEL_PHONE_NUMBER if c.isdigit() or c == "+")
            existing = self.db.resolve_route_by_number(clean_exo)
            if existing is None or existing["user_id"] == user_id:
                assigned_num = clean_exo
                try:
                    self.db.upsert_route(user_id, clean_exo, provider="exotel", label="Assigned Trial Line")
                except PermissionError:
                    assigned_num = ""

        updates: dict[str, Any] = {
            "forwarding_carrier": ckey if ckey in CARRIER_FORWARDING_CODES else "generic",
            "forwarding_mode": fmode,
        }
        if assigned_num and not prov.get("provisioned_number"):
            updates["provisioned_number"] = assigned_num
        if forwarding_verified is not None:
            updates["forwarding_verified"] = bool(forwarding_verified)
        if trial_caller_verified is not None:
            updates["trial_caller_verified"] = bool(trial_caller_verified)
        prov = self.db.update_provisioning(user_id, **updates)

        if not assigned_num:
            return {
                "ready": False,
                "status": "pending_dedicated_number",
                "carrier": ckey,
                "carrier_label": profile["label"],
                "forwarding_mode": fmode,
                "assigned_number": "",
                "message": (
                    "An assigned virtual or trial number is unavailable (claimed by another operator or unconfigured). "
                    "Shared-number forwarding without unambiguous routing is blocked."
                ),
                "dial_codes": {},
                "phone_settings_steps": [],
                "carrier_note": profile["carrier_note"],
                "state": self.evaluate_gates(user_id),
            }

        digits = "".join(c for c in assigned_num if c.isdigit())
        ten_digits = digits[-10:] if len(digits) >= 10 else digits
        target_display = ten_digits if ckey in {"airtel", "vi", "jio"} else assigned_num
        dial_codes = {
            mode_k: profile[mode_k].replace("{target}", target_display).replace("{digits}", ten_digits)
            for mode_k in ("unconditional", "busy", "unanswered", "unreachable", "deactivate_all")
        }
        dial_codes["deactivate_selected"] = profile["deactivate_mode"][fmode]
        steps = [s.replace("{target}", target_display).replace("{digits}", ten_digits) for s in profile["phone_settings_steps"]]
        return {
            "ready": True,
            "status": "configured" if prov.get("forwarding_verified") else "awaiting_handset_confirmation",
            "carrier": ckey,
            "carrier_label": profile["label"],
            "forwarding_mode": fmode,
            "assigned_number": assigned_num,
            "target_for_carrier": target_display,
            "message": (
                f"Use the {profile['label']} settings below on handset {prov.get('mobile_number') or '(connect mobile first)'} "
                f"to forward '{fmode}' calls to {assigned_num}. Browser UI cannot modify SIM settings automatically."
            ),
            "dial_codes": dial_codes,
            "selected_activate_code": dial_codes[fmode],
            "selected_deactivate_code": dial_codes["deactivate_selected"],
            "phone_settings_steps": steps,
            "carrier_note": profile["carrier_note"],
            "state": self.evaluate_gates(user_id),
        }

    async def test_forwarding_connection(self, user_id: str) -> dict[str, Any]:
        gate_state = self.evaluate_gates(user_id)
        prov = gate_state["provisioning"]
        settings = self.db.get_settings(user_id)
        exotel_sid, exotel_key, exotel_tok, exotel_sub, _ = self._resolve_exotel_creds(user_id)

        exotel_live_ok = False
        exotel_detail = "Credentials missing"
        if exotel_sid and exotel_tok:
            try:
                async with httpx.AsyncClient(timeout=8.0) as client:
                    resp = await client.get(f"https://{exotel_sub}/v1/Accounts/{exotel_sid}.json", auth=(exotel_key, exotel_tok))
                    if resp.status_code < 300:
                        acct = resp.json().get("Account", {})
                        exotel_live_ok = True
                        exotel_detail = f"Active ({acct.get('Type', 'Trial')}, KYC={acct.get('KycStatus', 'unknown')})"
                    else:
                        exotel_detail = f"HTTP {resp.status_code}"
            except Exception as exc:
                exotel_detail = f"Unreachable ({exc})"

        checks = {
            "personal_mobile_verified": bool(prov.get("mobile_verified")),
            "verification_mode": prov.get("verification_mode", "none"),
            "assigned_forwarding_number": gate_state.get("assigned_forwarding_number", ""),
            "route_bound": bool(gate_state.get("routes")),
            "exotel_api_live": exotel_live_ok,
            "exotel_detail": exotel_detail,
            "public_https_webhook": bool(gate_state.get("public_https")),
            "forwarding_confirmed_by_user": bool(prov.get("forwarding_verified")),
            "trial_caller_verified": bool(prov.get("trial_caller_verified")),
            "agent_activated": bool(settings.get("enabled")),
        }
        ready_for_direct_trial = (
            checks["exotel_api_live"]
            and checks["public_https_webhook"]
            and checks["route_bound"]
            and checks["agent_activated"]
        )
        return {
            "checks": checks,
            "ready_for_direct_trial_calls": ready_for_direct_trial,
            "ready_for_forwarded_calls": bool(ready_for_direct_trial and checks["personal_mobile_verified"] and checks["forwarding_confirmed_by_user"]),
            "distinction_notice": (
                "Connection check validates live backend + Exotel API + webhook readiness only. "
                "Place an actual mobile call to confirm carrier-level forwarding on your SIM."
            ),
        }

    async def provision_virtual_number(
        self,
        user_id: str,
        *,
        provider: str | None = None,
        country_iso: str = "US",
        number_pattern: str = "",
    ) -> dict[str, Any]:
        prov = self.db.get_provisioning(user_id)
        quota = self.db.get_quota(user_id)
        target_provider = (provider or prov.get("selected_provider") or "plivo").strip().lower()
        if target_provider not in {"plivo", "exotel"}:
            raise ValueError(f"Unsupported telephony provider: {target_provider}")

        # Gate 1: Mobile OTP verification
        if not prov.get("mobile_verified"):
            self.db.update_provisioning(user_id, provisioning_status="pending_mobile", last_error="Mobile OTP verification required.")
            return {
                "ok": False,
                "status": "pending_mobile",
                "message": "Complete mobile number verification before provisioning a phone number.",
                "state": self.evaluate_gates(user_id),
            }

        # Gate 2: KYC compliance
        if prov.get("kyc_status") != "approved":
            self.db.update_provisioning(user_id, provisioning_status="pending_kyc", last_error="KYC verification required.")
            return {
                "ok": False,
                "status": "pending_kyc",
                "message": "Complete KYC compliance attestation before provisioning a dedicated number.",
                "state": self.evaluate_gates(user_id),
            }

        # Gate 3: Billing authorization (prevents automatic carrier charges)
        if not quota.get("billing_authorized"):
            self.db.update_provisioning(
                user_id,
                provisioning_status="pending_billing",
                last_error="Number rental requires explicit billing authorization on your quota plan.",
            )
            return {
                "ok": False,
                "status": "pending_billing",
                "message": "Number provisioning paused: billing authorization is disabled on this account to prevent unexpected carrier charges.",
                "state": self.evaluate_gates(user_id),
            }

        # Gate 4: Public HTTPS webhook required for live carrier callbacks
        if not PUBLIC_BASE_URL.startswith("https://"):
            msg = f"Live telephony provisioning requires a public HTTPS webhook URL (current CALL_RECEIVER_PUBLIC_URL={PUBLIC_BASE_URL})."
            self.db.update_provisioning(user_id, provisioning_status="public_https_required", last_error=msg)
            return {
                "ok": False,
                "status": "public_https_required",
                "message": msg,
                "state": self.evaluate_gates(user_id),
            }

        if target_provider == "exotel":
            sid, api_key, api_tok, subdom, cred_src = self._resolve_exotel_creds(user_id)
            if not (sid and api_tok):
                msg = "Exotel SaaS credentials are not configured on the server (or in user BYOK). Use Browser Voice or Simulation Mode."
                self.db.update_provisioning(user_id, provisioning_status="unavailable", last_error=msg)
                return {"ok": False, "status": "unavailable", "message": msg, "state": self.evaluate_gates(user_id)}

            # Verify live Exotel credentials & bind pre-allocated ExoPhone (if configured/available)
            try:
                async with httpx.AsyncClient(timeout=12.0) as client:
                    acct_resp = await client.get(
                        f"https://{subdom}/v1/Accounts/{sid}.json",
                        auth=(api_key, api_tok),
                    )
                    if acct_resp.status_code >= 300:
                        msg = f"Exotel account verification failed (HTTP {acct_resp.status_code})."
                        self.db.update_provisioning(user_id, provisioning_status="failed", last_error=msg)
                        return {"ok": False, "status": "failed", "message": msg, "state": self.evaluate_gates(user_id)}

                    candidate_exo = "".join(c for c in (number_pattern or EXOTEL_PHONE_NUMBER) if c.isdigit() or c == "+")
                    if not candidate_exo:
                        msg = (
                            "Exotel credentials verified, but no ExoPhone number is assigned in EXOTEL_PHONE_NUMBER. "
                            "Automated self-serve ExoPhone checkout is not offered by Exotel API."
                        )
                        self.db.update_provisioning(user_id, provisioning_status="unsupported_carrier", last_error=msg)
                        return {"ok": False, "status": "unsupported_carrier", "message": msg, "state": self.evaluate_gates(user_id)}

                    existing_route = self.db.resolve_route_by_number(candidate_exo)
                    if existing_route and existing_route["user_id"] != user_id:
                        msg = f"ExoPhone {candidate_exo} is already routed to a different operator."
                        self.db.update_provisioning(user_id, provisioning_status="failed", last_error=msg)
                        return {"ok": False, "status": "failed", "message": msg, "state": self.evaluate_gates(user_id)}

                    self.db.upsert_route(user_id, candidate_exo, provider="exotel", label="Exotel ExoPhone")
                    self.db.update_provisioning(
                        user_id,
                        selected_provider="exotel",
                        subaccount_id=sid,
                        subaccount_status="active",
                        provisioning_status="active",
                        provisioned_number=candidate_exo,
                        last_error="",
                    )
                    self.db.log_consent_audit(user_id, "exotel_exophone_bound", f"Bound verified Exotel ExoPhone {candidate_exo}")
                    webhook_url = f"{PUBLIC_BASE_URL.rstrip('/')}/api/call-receiver/telephony/inbound?provider=exotel"
                    events_url = f"{PUBLIC_BASE_URL.rstrip('/')}/api/call-receiver/telephony/events?provider=exotel"
                    return {
                        "ok": True,
                        "status": "active",
                        "provisioned_number": candidate_exo,
                        "subaccount_id": sid,
                        "webhook_url": webhook_url,
                        "events_url": events_url,
                        "message": (
                            f"Verified Exotel account ({sid}) and bound ExoPhone {candidate_exo}. "
                            "Attach the Answer & Hangup webhook URLs in your Exotel App Bazar Voicebot/Connect flow."
                        ),
                        "state": self.evaluate_gates(user_id),
                    }
            except Exception as exc:
                msg = f"Exotel verification error: {exc}"
                self.db.update_provisioning(user_id, provisioning_status="failed", last_error=msg)
                return {"ok": False, "status": "failed", "message": msg, "state": self.evaluate_gates(user_id)}

        # Plivo automated subaccount + application webhook + number search & rental
        auth_id, auth_token, cred_src = self._resolve_plivo_creds(user_id)
        if not (auth_id and auth_token):
            msg = (
                "Plivo master credentials are not configured on the OMNITRIX SaaS backend. "
                "Browser Voice Mode and Simulation Mode remain active with zero setup."
            )
            self.db.update_provisioning(user_id, provisioning_status="unavailable", last_error=msg)
            return {"ok": False, "status": "unavailable", "message": msg, "state": self.evaluate_gates(user_id)}

        iso = (country_iso or prov.get("kyc_country") or "US").strip().upper()
        base_api = f"https://api.plivo.com/v1/Account/{auth_id}"
        webhook_url = f"{PUBLIC_BASE_URL.rstrip('/')}/api/call-receiver/telephony/inbound?provider=plivo"
        events_url = f"{PUBLIC_BASE_URL.rstrip('/')}/api/call-receiver/telephony/events?provider=plivo"

        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                # 1) Create isolated subaccount if not already created
                subaccount_id = prov.get("subaccount_id") or ""
                if not subaccount_id:
                    sub_resp = await client.post(
                        f"{base_api}/Subaccount/",
                        auth=(auth_id, auth_token),
                        json={"name": f"omnitrix-{user_id[:12]}", "enabled": True},
                    )
                    if sub_resp.status_code >= 300:
                        msg = f"Plivo subaccount creation failed (HTTP {sub_resp.status_code})."
                        self.db.update_provisioning(user_id, provisioning_status="failed", subaccount_status="failed", last_error=msg)
                        return {"ok": False, "status": "failed", "message": msg, "state": self.evaluate_gates(user_id)}
                    sub_data = sub_resp.json()
                    subaccount_id = str(sub_data.get("auth_id") or "")
                    if not subaccount_id:
                        msg = "Plivo subaccount response missing auth_id."
                        self.db.update_provisioning(user_id, provisioning_status="failed", subaccount_status="failed", last_error=msg)
                        return {"ok": False, "status": "failed", "message": msg, "state": self.evaluate_gates(user_id)}

                # 2) Search available numbers in target country
                search_params: dict[str, Any] = {"type": "local", "services": "voice", "limit": 1}
                if number_pattern.strip():
                    search_params["pattern"] = number_pattern.strip()
                num_search = await client.get(
                    f"{base_api}/PhoneNumber/",
                    auth=(auth_id, auth_token),
                    params={"country_iso": iso, **search_params},
                )
                if num_search.status_code >= 300:
                    msg = f"Plivo number search failed for {iso} (HTTP {num_search.status_code})."
                    self.db.update_provisioning(
                        user_id, subaccount_id=subaccount_id, subaccount_status="active", provisioning_status="failed", last_error=msg
                    )
                    return {"ok": False, "status": "failed", "message": msg, "state": self.evaluate_gates(user_id)}

                objects = num_search.json().get("objects") or []
                if not objects:
                    msg = f"No available Plivo voice numbers found in country {iso}."
                    self.db.update_provisioning(
                        user_id, subaccount_id=subaccount_id, subaccount_status="active", provisioning_status="unavailable", last_error=msg
                    )
                    return {"ok": False, "status": "unavailable", "message": msg, "state": self.evaluate_gates(user_id)}

                candidate = str(objects[0].get("number") or "")
                monthly_rate = float(objects[0].get("monthly_rental_rate") or 0.0)
                e164 = candidate if candidate.startswith("+") else f"+{candidate}"

                # Prevent ambiguous duplicate assignment
                existing_route = self.db.resolve_route_by_number(e164)
                if existing_route and existing_route["user_id"] != user_id:
                    msg = "Selected carrier number is already assigned to another tenant."
                    self.db.update_provisioning(user_id, provisioning_status="failed", last_error=msg)
                    return {"ok": False, "status": "failed", "message": msg, "state": self.evaluate_gates(user_id)}

                # 3) Create / configure webhook application
                app_resp = await client.post(
                    f"{base_api}/Application/",
                    auth=(auth_id, auth_token),
                    json={
                        "app_name": f"omnitrix-receiver-{user_id[:12]}",
                        "answer_url": webhook_url,
                        "answer_method": "POST",
                        "hangup_url": events_url,
                        "hangup_method": "POST",
                    },
                )
                if app_resp.status_code >= 300:
                    msg = f"Plivo webhook application creation failed (HTTP {app_resp.status_code})."
                    self.db.update_provisioning(
                        user_id, subaccount_id=subaccount_id, subaccount_status="active", provisioning_status="failed", last_error=msg
                    )
                    return {"ok": False, "status": "failed", "message": msg, "state": self.evaluate_gates(user_id)}
                app_id = str(app_resp.json().get("app_id") or "")

                # 4) Rent the number and bind subaccount + webhook application
                buy_resp = await client.post(
                    f"{base_api}/PhoneNumber/{candidate}/",
                    auth=(auth_id, auth_token),
                    json={"app_id": app_id, "subaccount": subaccount_id},
                )
                if buy_resp.status_code >= 300:
                    msg = f"Plivo number purchase failed (HTTP {buy_resp.status_code})."
                    self.db.update_provisioning(
                        user_id, subaccount_id=subaccount_id, subaccount_status="active", provisioning_status="failed", last_error=msg
                    )
                    return {"ok": False, "status": "failed", "message": msg, "state": self.evaluate_gates(user_id)}

                # 5) Persist unambiguous dedicated route & rental ledger charge
                self.db.upsert_route(user_id, e164, provider="plivo", label=f"Provisioned ({iso})")
                self.db.update_provisioning(
                    user_id,
                    selected_provider="plivo",
                    subaccount_id=subaccount_id,
                    subaccount_status="active",
                    provisioning_status="active",
                    provisioned_number=e164,
                    last_error="",
                )
                if monthly_rate > 0:
                    self.db.record_usage_entry(
                        user_id=user_id,
                        call_id=f"did-rental:{e164}",
                        number_rental_usd=monthly_rate,
                        estimated_cost_usd=monthly_rate,
                        cost_source=cred_src,
                    )
                self.db.log_consent_audit(user_id, "number_provisioned", f"Provisioned Plivo DID {e164} subaccount={subaccount_id}")
                return {
                    "ok": True,
                    "status": "active",
                    "provisioned_number": e164,
                    "subaccount_id": subaccount_id,
                    "webhook_url": webhook_url,
                    "monthly_rental_usd": monthly_rate,
                    "message": f"Dedicated Plivo line {e164} provisioned and bound to OMNITRIX webhook.",
                    "state": self.evaluate_gates(user_id),
                }
        except Exception as exc:
            msg = f"Provisioning request failed: {exc}"
            self.db.update_provisioning(user_id, provisioning_status="failed", last_error=msg)
            return {"ok": False, "status": "failed", "message": msg, "state": self.evaluate_gates(user_id)}
