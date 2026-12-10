"""Streaming Speech-to-Text (Deepgram Nova-2 primary, Smallest.ai Pulse for Telugu/Indian languages)."""
from __future__ import annotations

import io
import logging
import wave
from typing import Any

import httpx

from call_receiver.config import (
    DEEPGRAM_API_KEY,
    DEEPGRAM_STT_MODEL,
    SMALLEST_API_KEY,
    SMALLEST_STT_MODEL,
    STT_PROVIDER,
)

logger = logging.getLogger("call_receiver.voice.stt")


def _pcm16_to_wav(pcm_bytes: bytes, sample_rate: int = 16000, channels: int = 1) -> bytes:
    """Wrap raw 16-bit signed LE PCM bytes into a standard WAV container for REST STT."""
    if pcm_bytes.startswith(b"RIFF"):
        return pcm_bytes
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_bytes)
    return buf.getvalue()


class StreamingSTT:
    def __init__(self) -> None:
        self.deepgram_ready = bool(DEEPGRAM_API_KEY)
        self.smallest_ready = bool(SMALLEST_API_KEY)

    def supports_language(self, lang: str) -> bool:
        code = (lang or "en").lower()
        if code == "en":
            return True
        if code == "hi":
            return self.deepgram_ready or self.smallest_ready
        if code == "te":
            return self.smallest_ready
        return False

    async def transcribe_pcm16(
        self,
        pcm_bytes: bytes,
        language: str = "en",
        *,
        deepgram_api_key: str | None = None,
        smallest_api_key: str | None = None,
    ) -> dict[str, Any]:
        """Transcribe an audio segment via Smallest.ai Pulse (Telugu/Indian) or Deepgram Nova-2."""
        if not pcm_bytes:
            return {"ok": False, "text": "", "reason": "empty_audio"}
        lang = (language or "en").lower()
        smallest_key = smallest_api_key or SMALLEST_API_KEY
        dg_key = deepgram_api_key or DEEPGRAM_API_KEY

        if lang == "te" and smallest_key:
            return await self._smallest_stt(pcm_bytes, "te", api_key=smallest_key)
        if lang == "hi" and smallest_key and (STT_PROVIDER == "smallest" or not dg_key):
            return await self._smallest_stt(pcm_bytes, "hi", api_key=smallest_key)
        if STT_PROVIDER == "smallest" and smallest_key:
            target_lang = lang if lang in {"en", "hi", "te"} else "en"
            return await self._smallest_stt(pcm_bytes, target_lang, api_key=smallest_key)
        if dg_key:
            dg_lang = "hi" if lang == "hi" else "en"
            return await self._deepgram_rest_stt(pcm_bytes, dg_lang, api_key=dg_key)
        if smallest_key:
            target_lang = lang if lang in {"en", "hi", "te"} else "en"
            return await self._smallest_stt(pcm_bytes, target_lang, api_key=smallest_key)
        return {
            "ok": False,
            "text": "",
            "reason": "stt_key_not_configured",
        }

    async def _deepgram_rest_stt(self, pcm_bytes: bytes, language: str, *, api_key: str | None = None) -> dict[str, Any]:
        key = api_key or DEEPGRAM_API_KEY
        url = (
            f"https://api.deepgram.com/v1/listen?model={DEEPGRAM_STT_MODEL}"
            f"&encoding=linear16&sample_rate=16000&channels=1&language={language}&smart_format=true"
        )
        headers = {
            "Authorization": f"Token {key}",
            "Content-Type": "audio/l16",
        }
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                r = await client.post(url, headers=headers, content=pcm_bytes)
                r.raise_for_status()
                data = r.json()
                alts = data.get("results", {}).get("channels", [{}])[0].get("alternatives", [{}])
                transcript = (alts[0].get("transcript") or "").strip() if alts else ""
                return {"ok": bool(transcript), "text": transcript, "provider": "deepgram"}
        except Exception as e:
            logger.warning("Deepgram STT request failed: %s", e)
            return {"ok": False, "text": "", "reason": str(e)}

    async def _smallest_stt(self, pcm_bytes: bytes, language_code: str, *, api_key: str | None = None) -> dict[str, Any]:
        """Smallest.ai Waves Pulse REST adapter for Telugu, Hindi, and English audio."""
        key = api_key or SMALLEST_API_KEY
        wav_payload = _pcm16_to_wav(pcm_bytes, sample_rate=16000, channels=1)
        lang = language_code if language_code in {"en", "hi", "te"} else "en"
        url = f"https://api.smallest.ai/waves/v1/pulse/get_text?model={SMALLEST_STT_MODEL}&language={lang}"
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                r = await client.post(
                    url,
                    headers={
                        "Authorization": f"Bearer {key}",
                        "Content-Type": "audio/wav",
                    },
                    content=wav_payload,
                )
                r.raise_for_status()
                data = r.json()
                transcript = (data.get("transcription") or data.get("transcript") or "").strip()
                return {
                    "ok": bool(transcript),
                    "text": transcript,
                    "provider": "smallest",
                    "language": lang,
                }
        except Exception as e:
            logger.warning("Smallest.ai Pulse STT request failed: %s", e)
            return {"ok": False, "text": "", "reason": str(e)}
