"""
OMNITRIX AI Call Receiver — Configuration & Provider Readiness Validation.
All credentials remain strictly server-side and are redacted in logs.
"""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

CALL_RECEIVER_HOME = Path(__file__).resolve().parent
OMNITRIX_ROOT = CALL_RECEIVER_HOME.parent


def _load_env_file(env_path: Path) -> None:
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_env_file(CALL_RECEIVER_HOME / ".env")
_load_env_file(OMNITRIX_ROOT / ".env")
_load_env_file(OMNITRIX_ROOT / "daner" / ".env")

DATA_DIR = Path(os.getenv("CALL_RECEIVER_DATA_DIR", str(OMNITRIX_ROOT / "data")))
DATA_DIR.mkdir(parents=True, exist_ok=True)

DATABASE_URL = os.getenv("CALL_RECEIVER_DATABASE_URL", "")
SQLITE_PATH = Path(os.getenv("CALL_RECEIVER_DB_PATH", str(DATA_DIR / "call_receiver.sqlite")))

HOST = os.getenv("CALL_RECEIVER_HOST", "127.0.0.1")
PORT = int(os.getenv("CALL_RECEIVER_PORT", "8742"))
PUBLIC_BASE_URL = os.getenv("CALL_RECEIVER_PUBLIC_URL", os.getenv("APP_URL", "http://localhost:3000")).rstrip("/")
INTERNAL_PROXY_SECRET = os.getenv("CALL_RECEIVER_INTERNAL_SECRET", "")

def _clean_secret(value: str) -> str:
    s = (value or "").strip()
    low = s.lower()
    if not s or low.startswith(("your_", "replace_with_", "your-")) or "example.ngrok" in low:
        return ""
    return s


# LLM providers
LLM_PROVIDER = os.getenv("CALL_RECEIVER_LLM_PROVIDER", "gemini").lower()
GEMINI_API_KEY = _clean_secret(os.getenv("GEMINI_API_KEY", ""))
GEMINI_MODEL = os.getenv("CALL_RECEIVER_GEMINI_MODEL", "gemini-3.5-flash-lite")
GEMINI_API_VERSION = os.getenv("GEMINI_API_VERSION", "v1")
os.environ.setdefault("GOOGLE_GENAI_API_VERSION", GEMINI_API_VERSION)
OPENAI_API_KEY = _clean_secret(os.getenv("OPENAI_API_KEY", ""))
OPENAI_MODEL = os.getenv("CALL_RECEIVER_OPENAI_MODEL", "gpt-4o-mini")
GROQ_API_KEY = _clean_secret(os.getenv("GROQ_API_KEY", ""))
GROQ_MODEL = os.getenv("CALL_RECEIVER_GROQ_MODEL", "llama-3.3-70b-versatile")

# Voice STT / TTS
TELEPHONY_PROVIDER = os.getenv("CALL_RECEIVER_TELEPHONY_PROVIDER", "plivo").lower()
PLIVO_AUTH_ID = _clean_secret(os.getenv("PLIVO_AUTH_ID", ""))
PLIVO_AUTH_TOKEN = _clean_secret(os.getenv("PLIVO_AUTH_TOKEN", ""))
PLIVO_PHONE_NUMBER = os.getenv("PLIVO_PHONE_NUMBER", "").strip()

EXOTEL_SID = _clean_secret(os.getenv("EXOTEL_SID", ""))
EXOTEL_API_KEY = _clean_secret(os.getenv("EXOTEL_API_KEY", ""))
EXOTEL_API_TOKEN = _clean_secret(os.getenv("EXOTEL_API_TOKEN", ""))
EXOTEL_SUBDOMAIN = os.getenv("EXOTEL_SUBDOMAIN", "api.exotel.com").strip() or "api.exotel.com"
EXOTEL_PHONE_NUMBER = os.getenv("EXOTEL_PHONE_NUMBER", "").strip()

STT_PROVIDER = os.getenv("CALL_RECEIVER_STT_PROVIDER", "deepgram").lower()
TTS_PROVIDER = os.getenv("CALL_RECEIVER_TTS_PROVIDER", "deepgram").lower()
DEEPGRAM_API_KEY = _clean_secret(os.getenv("DEEPGRAM_API_KEY", ""))
DEEPGRAM_STT_MODEL = os.getenv("DEEPGRAM_STT_MODEL", "nova-2")
DEEPGRAM_TTS_MODEL = os.getenv("DEEPGRAM_TTS_MODEL", "aura-orion-en")
SMALLEST_API_KEY = _clean_secret(os.getenv("SMALLEST_API_KEY", ""))
SMALLEST_TTS_MODEL = os.getenv("SMALLEST_TTS_MODEL", "lightning-v3.1").strip() or "lightning-v3.1"
SMALLEST_TTS_VOICE = os.getenv("SMALLEST_TTS_VOICE", "harsh").strip() or "harsh"
SMALLEST_STT_MODEL = os.getenv("SMALLEST_STT_MODEL", "pulse").strip() or "pulse"

# Notifications & Security
WEBHOOK_TEST_TOKEN = os.getenv("CALL_RECEIVER_WEBHOOK_TEST_TOKEN", "")
NOTIFY_WEBHOOK_URL = os.getenv("CALL_RECEIVER_NOTIFY_WEBHOOK_URL", "")
SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASS = os.getenv("SMTP_PASS", "")

RETENTION_DAYS_DEFAULT = int(os.getenv("CALL_RECEIVER_RETENTION_DAYS", "30"))
RATE_LIMIT_RPM = int(os.getenv("CALL_RECEIVER_RATE_LIMIT_RPM", "240"))
OUTBOUND_CALLER_ENABLED = os.getenv("CALL_RECEIVER_ALLOW_OUTBOUND", "false").lower() in {"1", "true", "yes"}
SECRET_ENCRYPTION_KEY = os.getenv(
    "CALL_RECEIVER_SECRET_KEY",
    os.getenv("CALL_RECEIVER_INTERNAL_SECRET", "omnitrix-local-dev-byok-key-rotate-in-prod"),
)
ALLOW_DEV_OTP = (
    os.getenv("CALL_RECEIVER_ALLOW_DEV_OTP", os.getenv("OMNITRIX_ALLOW_DEV_OTP", "false")).lower()
    in {"1", "true", "yes"}
)
SMS_WEBHOOK_URL = os.getenv("CALL_RECEIVER_SMS_WEBHOOK_URL", os.getenv("OMNITRIX_SMS_WEBHOOK_URL", ""))
DEFAULT_MONTHLY_MINUTES = int(os.getenv("CALL_RECEIVER_DEFAULT_MONTHLY_MINUTES", "60"))
DEFAULT_DAILY_CALLS = int(os.getenv("CALL_RECEIVER_DEFAULT_DAILY_CALLS", "25"))
DEFAULT_MAX_CONCURRENT = int(os.getenv("CALL_RECEIVER_DEFAULT_CONCURRENT", "2"))
DEFAULT_MONTHLY_SPEND_USD = float(os.getenv("CALL_RECEIVER_DEFAULT_SPEND_USD", "5.0"))


def redact_secret(value: str) -> str:
    if not value:
        return ""
    if len(value) <= 6:
        return "***"
    return f"{value[:2]}***{value[-2:]}"


def get_provider_readiness() -> dict[str, Any]:
    """Return honest capability & readiness flags without faking external connections."""
    plivo_ok = bool(PLIVO_AUTH_ID and PLIVO_AUTH_TOKEN)
    exotel_ok = bool(EXOTEL_SID and EXOTEL_API_TOKEN)
    telephony_connected = (
        plivo_ok if TELEPHONY_PROVIDER == "plivo"
        else exotel_ok if TELEPHONY_PROVIDER == "exotel"
        else (plivo_ok or exotel_ok)
    )
    deepgram_ok = bool(DEEPGRAM_API_KEY)
    smallest_ok = bool(SMALLEST_API_KEY)
    speech_ok = deepgram_ok or smallest_ok
    llm_ok = bool(GEMINI_API_KEY or OPENAI_API_KEY or GROQ_API_KEY)
    public_https = PUBLIC_BASE_URL.startswith("https://")

    blockers: list[str] = []
    if not telephony_connected:
        blockers.append(
            f"Telephony provider ({TELEPHONY_PROVIDER}) credentials not set (PLIVO_AUTH_ID/PLIVO_AUTH_TOKEN or EXOTEL_SID/EXOTEL_API_TOKEN)."
        )
    if not public_https:
        blockers.append(
            f"Public HTTPS/WSS webhook URL required for live carrier callbacks (current: {PUBLIC_BASE_URL})."
        )
    if not speech_ok:
        blockers.append(
            "No cloud STT/TTS key set (DEEPGRAM_API_KEY or SMALLEST_API_KEY); live telephone speech unavailable (Browser Test Mode & local NLU fallback remain active)."
        )
    if not llm_ok:
        blockers.append(
            "No LLM API key configured (GEMINI_API_KEY/OPENAI_API_KEY/GROQ_API_KEY); deterministic fallback collector active."
        )

    supported_languages = ["en"]
    if deepgram_ok or smallest_ok or llm_ok:
        # Smallest.ai Lightning v3.1 + Pulse provide native Hindi & Telugu; Deepgram Nova-2 supports English + Hindi
        if smallest_ok:
            supported_languages.extend(["hi", "te"])
        elif deepgram_ok:
            supported_languages.append("hi")

    return {
        "telephony_provider": TELEPHONY_PROVIDER,
        "telephony_connected": telephony_connected,
        "plivo_configured": plivo_ok,
        "exotel_configured": exotel_ok,
        "exotel_phone_number": EXOTEL_PHONE_NUMBER,
        "stt_provider": STT_PROVIDER,
        "stt_configured": speech_ok,
        "tts_provider": TTS_PROVIDER,
        "tts_configured": speech_ok,
        "smallest_configured": smallest_ok,
        "llm_provider": LLM_PROVIDER,
        "llm_configured": llm_ok,
        "public_https": public_https,
        "public_base_url": PUBLIC_BASE_URL,
        "outbound_caller_enabled": OUTBOUND_CALLER_ENABLED,
        "test_mode_available": True,
        "live_telephony_ready": bool(telephony_connected and public_https and speech_ok),
        "supported_languages": supported_languages,
        "saas_central_managed": True,
        "sms_verification_configured": bool(SMS_WEBHOOK_URL or plivo_ok),
        "billing_gate_required": True,
        "byok_supported": True,
        "blockers": blockers,
    }
