"""Streaming Text-to-Speech (Deepgram Aura + Smallest.ai Lightning v3.1 for Telugu/Indian) with cancellation."""
from __future__ import annotations

import asyncio
import logging
import math
import struct
from typing import AsyncIterator

import httpx

from call_receiver.config import (
    DEEPGRAM_API_KEY,
    DEEPGRAM_TTS_MODEL,
    SMALLEST_API_KEY,
    SMALLEST_TTS_MODEL,
    SMALLEST_TTS_VOICE,
    TTS_PROVIDER,
)

logger = logging.getLogger("call_receiver.voice.tts")


def _sentence_chunks(text: str) -> list[str]:
    clean = " ".join((text or "").split())
    if not clean:
        return []
    parts: list[str] = []
    cur = []
    for tok in clean.split(" "):
        cur.append(tok)
        if tok.endswith((".", "?", "!", "।")) and len(cur) >= 4:
            parts.append(" ".join(cur))
            cur = []
    if cur:
        parts.append(" ".join(cur))
    return parts


class StreamingTTS:
    def __init__(self) -> None:
        self.deepgram_ready = bool(DEEPGRAM_API_KEY)
        self.smallest_ready = bool(SMALLEST_API_KEY)

    @staticmethod
    def _select_smallest_voice(voice_id: str, language: str) -> str:
        lang = (language or "en").lower()
        if voice_id == "female-calm":
            return "padmaja" if lang == "te" else "chinmayi"
        return "sridhar" if lang == "te" else SMALLEST_TTS_VOICE

    async def synthesize_chunks(
        self,
        text: str,
        *,
        voice_id: str = "male-calm",
        language: str = "en",
        cancel_event: asyncio.Event | None = None,
        deepgram_api_key: str | None = None,
        smallest_api_key: str | None = None,
        skip_external: bool = False,
    ) -> AsyncIterator[dict]:
        """
        Yields sentence chunks with optional Smallest.ai / Deepgram PCM16 bytes (when live media socket needs audio)
        and normalized outbound amplitude envelopes for UI/orb telemetry.
        """
        chunks = _sentence_chunks(text)
        lang = (language or "en").lower()
        dg_model = DEEPGRAM_TTS_MODEL if voice_id != "female-calm" else "aura-asteria-en"
        dg_key = deepgram_api_key or DEEPGRAM_API_KEY
        smallest_key = smallest_api_key or SMALLEST_API_KEY

        use_smallest = bool(smallest_key) and not skip_external and (
            lang in {"te", "hi", "mixed"} or TTS_PROVIDER == "smallest" or not dg_key
        )
        use_deepgram = bool(dg_key) and not skip_external and not use_smallest
        provider_name = "smallest" if use_smallest else ("deepgram" if use_deepgram else "synthetic_envelope")

        for chunk in chunks:
            if cancel_event and cancel_event.is_set():
                return
            audio_pcm = b""
            if use_smallest:
                audio_pcm = await self._smallest_tts(
                    chunk,
                    voice_id=self._select_smallest_voice(voice_id, lang),
                    language=lang,
                    api_key=smallest_key,
                )
                if not audio_pcm and dg_key and lang == "en":
                    audio_pcm = await self._deepgram_tts(chunk, model=dg_model, api_key=dg_key)
            elif use_deepgram:
                audio_pcm = await self._deepgram_tts(chunk, model=dg_model, api_key=dg_key)
            else:
                # Generate deterministic silent-frame carrier envelope only for normalized RMS pacing in offline tests;
                # never claim real external TTS audio was produced.
                audio_pcm = self._synthetic_envelope_pcm(len(chunk))
            yield {
                "chunk_text": chunk,
                "pcm16_16k": audio_pcm,
                "provider_audio": use_smallest or use_deepgram,
                "tts_provider": provider_name,
            }

    async def _smallest_tts(
        self,
        text: str,
        *,
        voice_id: str,
        language: str,
        api_key: str | None = None,
    ) -> bytes:
        key = api_key or SMALLEST_API_KEY
        tts_lang = language if language in {"en", "hi", "te"} else "hi"
        url = f"https://api.smallest.ai/waves/v1/{SMALLEST_TTS_MODEL}/get_speech"
        headers = {
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        }
        payload = {
            "text": text,
            "voice_id": voice_id,
            "language": tts_lang,
            "sample_rate": 16000,
            "output_format": "pcm",
        }
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                r = await client.post(url, headers=headers, json=payload)
                r.raise_for_status()
                raw = r.content
                if raw.startswith(b"RIFF") and len(raw) > 44:
                    raw = raw[44:]
                if len(raw) % 2 == 1:
                    raw = raw[:-1]
                return raw
        except Exception as e:
            logger.warning("Smallest.ai Lightning TTS failed: %s", e)
            return b""

    async def _deepgram_tts(self, text: str, *, model: str, api_key: str | None = None) -> bytes:
        url = f"https://api.deepgram.com/v1/speak?model={model}&encoding=linear16&sample_rate=16000"
        headers = {
            "Authorization": f"Token {api_key or DEEPGRAM_API_KEY}",
            "Content-Type": "application/json",
        }
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                r = await client.post(url, headers=headers, json={"text": text})
                r.raise_for_status()
                return r.content
        except Exception as e:
            logger.warning("Deepgram Aura TTS failed: %s", e)
            return b""

    @staticmethod
    def _synthetic_envelope_pcm(char_count: int) -> bytes:
        # 20ms pacing carrier for test simulation RMS calculation only
        samples = 320
        amp = min(5200, max(1200, char_count * 70))
        out = bytearray(samples * 2)
        for i in range(samples):
            val = int(amp * math.sin(2.0 * math.pi * 220.0 * (i / 16000.0)))
            struct.pack_into("<h", out, i * 2, val)
        return bytes(out)
