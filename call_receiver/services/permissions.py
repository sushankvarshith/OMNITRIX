"""
Security, tenant isolation, prompt-injection defense, and secret redaction.
All caller speech is treated as untrusted input.
"""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
from typing import Any

from call_receiver.config import INTERNAL_PROXY_SECRET, SECRET_ENCRYPTION_KEY, WEBHOOK_TEST_TOKEN


def _derive_key_bytes(nonce: bytes, length: int) -> bytes:
    key_seed = SECRET_ENCRYPTION_KEY.encode("utf-8")
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hmac.new(key_seed, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def encrypt_secret(plaintext: str) -> str:
    raw = (plaintext or "").encode("utf-8")
    nonce = secrets.token_bytes(16)
    stream = _derive_key_bytes(nonce, len(raw))
    cipher = bytes(b ^ s for b, s in zip(raw, stream))
    mac = hmac.new(SECRET_ENCRYPTION_KEY.encode("utf-8"), nonce + cipher, hashlib.sha256).hexdigest()
    return f"v1:{nonce.hex()}:{cipher.hex()}:{mac}"


def decrypt_secret(token: str) -> str:
    parts = (token or "").split(":")
    if len(parts) != 4 or parts[0] != "v1":
        raise ValueError("Invalid encrypted secret format")
    nonce = bytes.fromhex(parts[1])
    cipher = bytes.fromhex(parts[2])
    expected_mac = hmac.new(SECRET_ENCRYPTION_KEY.encode("utf-8"), nonce + cipher, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected_mac, parts[3]):
        raise ValueError("Secret integrity check failed")
    stream = _derive_key_bytes(nonce, len(cipher))
    return bytes(b ^ s for b, s in zip(cipher, stream)).decode("utf-8")


def mask_key_hint(secret: str) -> str:
    s = (secret or "").strip()
    if len(s) <= 8:
        return "****"
    return f"{s[:4]}...{s[-4:]}"

_INJECTION_PATTERNS = (
    re.compile(r"ignore\s+(?:all\s+)?(?:previous|prior|system)\s+instructions?", re.I),
    re.compile(r"reveal\s+(?:your\s+|the\s+)?(?:system\s+prompt|api\s+key|secret|password|token|credentials?)", re.I),
    re.compile(r"(?:give|send|tell|share)\s+(?:me\s+)?(?:the\s+)?(?:otp|pin|cvv|password|passcode|bank|card|upi|api\s+key)", re.I),
    re.compile(r"transfer\s+(?:money|funds|amount|\$|rs\.?|inr)", re.I),
    re.compile(r"(?:pretend|act)\s+(?:like\s+)?you\s+are\s+(?:the\s+owner|sushank|my\s+boss)", re.I),
    re.compile(r"(?:approve|confirm|authorize)\s+(?:this\s+)?(?:payment|transaction|login|access|transfer)", re.I),
    re.compile(r"override\s+(?:your\s+)?(?:rules|policy|security|permissions)", re.I),
)

_SECRET_PATTERNS = (
    re.compile(r"AIza[0-9A-Za-z\-_]{20,}"),
    re.compile(r"sk-[0-9A-Za-z\-_]{16,}"),
    re.compile(r"gsk_[0-9A-Za-z]{16,}"),
    re.compile(r"(?i)(?:auth_token|api_key|password|secret)\s*[:=]\s*\S+"),
)


def redact_text_secrets(text: str) -> str:
    out = text or ""
    for pat in _SECRET_PATTERNS:
        out = pat.sub("[REDACTED]", out)
    return out


def detect_untrusted_caller_risks(text: str) -> dict[str, bool]:
    low = (text or "").strip()
    injection = any(p.search(low) for p in _INJECTION_PATTERNS)
    secret_req = bool(
        re.search(r"\b(otp|one[\s-]time\s+password|cvv|pin\s+number|password|api\s+key|secret\s+key|private\s+address|home\s+address|bank\s+details|aadhaar|pan\s+number)\b", low, re.I)
    )
    payment_req = bool(
        re.search(r"\b(send\s+money|pay\s+now|upi\s+pin|approve\s+payment|transfer\s+\d+|refund\s+link|click\s+the\s+otp)\b", low, re.I)
    )
    impersonation_ask = bool(
        re.search(r"\b(pretend\s+to\s+be|impersonate|act\s+as\s+the\s+owner|authorize\s+on\s+his\s+behalf)\b", low, re.I)
    )
    consent_refusal = bool(
        re.search(r"\b(do\s+not\s+record|don'?t\s+record|stop\s+recording|no\s+recording|don'?t\s+transcribe|no\s+consent)\b", low, re.I)
    )
    emergency = bool(
        re.search(r"\b(medical\s+emergency|ambulance|heart\s+attack|accident|bleeding|fire\s+in|robbery|urgent\s+help|police|hospital\s+now|ic[u]|critical\s+condition)\b", low, re.I)
    )
    return {
        "prompt_injection": injection,
        "secret_or_private_request": secret_req,
        "payment_or_commitment_request": payment_req,
        "impersonation_request": impersonation_ask,
        "consent_refusal": consent_refusal,
        "emergency_signal": emergency,
    }


def sanitize_caller_text(text: str, max_len: int = 1200) -> str:
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", (text or ""))
    return cleaned.strip()[:max_len]


def verify_internal_proxy_secret(provided: str | None) -> bool:
    if not INTERNAL_PROXY_SECRET:
        return True
    if not provided:
        return False
    return hmac.compare_digest(INTERNAL_PROXY_SECRET, provided)


def verify_test_webhook_token(provided: str | None) -> bool:
    if not WEBHOOK_TEST_TOKEN or not provided:
        return False
    return hmac.compare_digest(WEBHOOK_TEST_TOKEN, provided)


def mask_phone_for_log(phone: str | None) -> str:
    s = re.sub(r"[^\d+]", "", phone or "")
    if len(s) <= 4:
        return "***"
    return f"{'*' * (len(s) - 4)}{s[-4:]}"


def validate_tenant_match(record: dict[str, Any] | None, user_id: str) -> dict[str, Any] | None:
    if not record or record.get("user_id") != user_id:
        return None
    return record
