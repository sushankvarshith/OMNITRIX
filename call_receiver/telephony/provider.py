"""
Telephony Provider Abstraction: Plivo (primary) & Exotel (optional Indian adapter).
Validates webhook cryptographic signatures and builds provider-specific XML & WebSocket stream payloads.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
from abc import ABC, abstractmethod
from html import escape
from typing import Any

from call_receiver.config import (
    EXOTEL_API_TOKEN,
    EXOTEL_SID,
    PLIVO_AUTH_ID,
    PLIVO_AUTH_TOKEN,
    PUBLIC_BASE_URL,
)
from call_receiver.services.permissions import verify_test_webhook_token


def _ws_url(path: str) -> str:
    base = PUBLIC_BASE_URL
    if base.startswith("https://"):
        return "wss://" + base[len("https://"):] + path
    if base.startswith("http://"):
        return "ws://" + base[len("http://"):] + path
    return base + path


class TelephonyProvider(ABC):
    name: str
    media_encoding: str = "audio/x-mulaw"

    @abstractmethod
    def verify_webhook(self, url: str, headers: dict[str, str], params: dict[str, Any]) -> bool:
        ...

    @abstractmethod
    def parse_inbound(self, params: dict[str, Any]) -> dict[str, Any]:
        ...

    @abstractmethod
    def build_answer_xml(self, *, call_id: str, stream_token: str, greeting: str | None = None) -> str:
        ...

    @abstractmethod
    def build_decline_xml(self, reason: str) -> str:
        ...

    @abstractmethod
    def build_transfer_xml(self, target_number: str, announce: str) -> str:
        ...

    @abstractmethod
    def format_outbound_media(self, payload_bytes: bytes, stream_id: str) -> dict[str, Any]:
        ...

    @abstractmethod
    def format_clear_audio(self, stream_id: str) -> dict[str, Any]:
        ...


class PlivoProvider(TelephonyProvider):
    name = "plivo"
    media_encoding = "audio/x-mulaw"

    def verify_webhook(self, url: str, headers: dict[str, str], params: dict[str, Any]) -> bool:
        lower_h = {k.lower(): v for k, v in headers.items()}
        if verify_test_webhook_token(lower_h.get("x-omnitrix-webhook-token")):
            return True
        if not PLIVO_AUTH_TOKEN:
            return False
        sig_v2 = lower_h.get("x-plivo-signature-v2", "")
        nonce = lower_h.get("x-plivo-signature-v2-nonce", "")
        if sig_v2 and nonce:
            base_url = url.split("?")[0]
            computed = base64.b64encode(
                hmac.new(
                    PLIVO_AUTH_TOKEN.encode("utf-8"),
                    f"{base_url}{nonce}".encode("utf-8"),
                    hashlib.sha256,
                ).digest()
            ).decode("utf-8")
            return hmac.compare_digest(computed, sig_v2)
        sig_v3 = lower_h.get("x-plivo-signature-v3", "")
        nonce_v3 = lower_h.get("x-plivo-signature-v3-nonce", "")
        if sig_v3 and nonce_v3:
            sorted_params = "".join(f"{k}{params[k]}" for k in sorted(params.keys()))
            msg = f"{url.split('?')[0]}{nonce_v3}{sorted_params}".encode("utf-8")
            computed = base64.b64encode(
                hmac.new(PLIVO_AUTH_TOKEN.encode("utf-8"), msg, hashlib.sha256).digest()
            ).decode("utf-8")
            return hmac.compare_digest(computed, sig_v3)
        return False

    def parse_inbound(self, params: dict[str, Any]) -> dict[str, Any]:
        fwd = str(params.get("ForwardedFrom") or params.get("forwarded_from") or params.get("Diversion") or "").strip()
        return {
            "provider": self.name,
            "provider_call_id": str(params.get("CallUUID") or params.get("call_uuid") or ""),
            "caller_number": str(params.get("From") or params.get("from") or "unknown"),
            "to_number": str(params.get("To") or params.get("to") or ""),
            "forwarded_from": fwd,
            "call_status": str(params.get("CallStatus") or params.get("Event") or "ringing").lower(),
            "hangup_cause": str(params.get("HangupCause") or ""),
        }

    def build_answer_xml(self, *, call_id: str, stream_token: str, greeting: str | None = None) -> str:
        ws_uri = escape(_ws_url(f"/api/call-receiver/telephony/media/plivo?call_id={call_id}&token={stream_token}"))
        speak_tag = f"<Speak>{escape(greeting)}</Speak>" if greeting else ""
        return (
            '<?xml version="1.0" encoding="UTF-8"?>'
            "<Response>"
            f"{speak_tag}"
            f'<Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-mulaw;rate=8000">{ws_uri}</Stream>'
            "</Response>"
        )

    def build_decline_xml(self, reason: str) -> str:
        return (
            '<?xml version="1.0" encoding="UTF-8"?>'
            "<Response>"
            f"<Speak>{escape(reason)}</Speak>"
            '<Hangup reason="rejected"/>'
            "</Response>"
        )

    def build_transfer_xml(self, target_number: str, announce: str) -> str:
        return (
            '<?xml version="1.0" encoding="UTF-8"?>'
            "<Response>"
            f"<Speak>{escape(announce)}</Speak>"
            f"<Dial><Number>{escape(target_number)}</Number></Dial>"
            "</Response>"
        )

    def format_outbound_media(self, payload_bytes: bytes, stream_id: str) -> dict[str, Any]:
        return {
            "event": "playAudio",
            "media": {
                "contentType": "audio/x-mulaw",
                "sampleRate": 8000,
                "payload": base64.b64encode(payload_bytes).decode("ascii"),
            },
            "streamId": stream_id,
        }

    def format_clear_audio(self, stream_id: str) -> dict[str, Any]:
        return {"event": "clearAudio", "streamId": stream_id}


class ExotelProvider(TelephonyProvider):
    """
    Indian telephony adapter (Exotel Voicebot / Stream).
    Exotel Voicebot streaming defaults to linear PCM16 8kHz (audio/l16;rate=8000).
    Supports X-Exotel-Signature HMAC validation or signed query/header webhook token
    for Exotel App Bazar Voicebot / Passthru URLs.
    """
    name = "exotel"
    media_encoding = "audio/l16;rate=8000"

    def verify_webhook(self, url: str, headers: dict[str, str], params: dict[str, Any]) -> bool:
        lower_h = {k.lower(): v for k, v in headers.items()}
        query_tok = str(params.get("token") or params.get("webhook_token") or "")
        if verify_test_webhook_token(lower_h.get("x-omnitrix-webhook-token") or query_tok):
            return True
        if not (EXOTEL_SID and EXOTEL_API_TOKEN):
            return False
        sig = lower_h.get("x-exotel-signature", "")
        if not sig:
            return False
        computed = hmac.new(
            EXOTEL_API_TOKEN.encode("utf-8"),
            url.encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        return hmac.compare_digest(computed, sig)

    def parse_inbound(self, params: dict[str, Any]) -> dict[str, Any]:
        fwd = str(
            params.get("ForwardedFrom")
            or params.get("forwarded_from")
            or params.get("Diversion")
            or params.get("DialWhomNumber")
            or ""
        ).strip()
        return {
            "provider": self.name,
            "provider_call_id": str(params.get("CallSid") or params.get("call_sid") or ""),
            "caller_number": str(params.get("CallFrom") or params.get("From") or "unknown"),
            "to_number": str(params.get("CallTo") or params.get("To") or ""),
            "forwarded_from": fwd,
            "call_status": str(params.get("Status") or "ringing").lower(),
            "hangup_cause": str(params.get("DisconnectReason") or ""),
        }

    def build_voicebot_url(self, *, call_id: str, stream_token: str) -> str:
        return _ws_url(f"/api/call-receiver/telephony/media/exotel?call_id={call_id}&token={stream_token}")

    def build_answer_xml(self, *, call_id: str, stream_token: str, greeting: str | None = None) -> str:
        ws_uri = escape(self.build_voicebot_url(call_id=call_id, stream_token=stream_token))
        return (
            '<?xml version="1.0" encoding="UTF-8"?>'
            "<Response>"
            f'<Connect><Stream url="{ws_uri}"/></Connect>'
            "</Response>"
        )

    def build_decline_xml(self, reason: str) -> str:
        return (
            '<?xml version="1.0" encoding="UTF-8"?>'
            "<Response>"
            f"<Say>{escape(reason)}</Say>"
            "<Hangup/>"
            "</Response>"
        )

    def build_transfer_xml(self, target_number: str, announce: str) -> str:
        return (
            '<?xml version="1.0" encoding="UTF-8"?>'
            "<Response>"
            f"<Say>{escape(announce)}</Say>"
            f"<Dial>{escape(target_number)}</Dial>"
            "</Response>"
        )

    def format_outbound_media(self, payload_bytes: bytes, stream_id: str) -> dict[str, Any]:
        return {
            "event": "media",
            "stream_sid": stream_id,
            "media": {
                "contentType": "audio/l16;rate=8000",
                "sampleRate": 8000,
                "payload": base64.b64encode(payload_bytes).decode("ascii"),
            },
        }

    def format_clear_audio(self, stream_id: str) -> dict[str, Any]:
        return {"event": "clear", "stream_sid": stream_id}


def get_provider(name: str = "plivo") -> TelephonyProvider:
    if (name or "").lower() == "exotel":
        return ExotelProvider()
    return PlivoProvider()
