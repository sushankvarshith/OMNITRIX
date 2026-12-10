"""
Call Receiver Multi-Provider LLM Client (Gemini Flash primary, OpenAI/Groq fallback).
Handles transient rate limits/model fallback and never exposes secrets or crashes on outage.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Any

import httpx

from call_receiver.config import (
    GEMINI_API_KEY,
    GEMINI_MODEL,
    GROQ_API_KEY,
    GROQ_MODEL,
    LLM_PROVIDER,
    OPENAI_API_KEY,
    OPENAI_MODEL,
)

logger = logging.getLogger("call_receiver.intelligence.llm")


def _extract_json_block(text: str) -> dict[str, Any] | None:
    if not text:
        return None
    raw = text.strip()
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.I)
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        m = re.search(r"\{[\s\S]*\}", raw)
        if m:
            try:
                parsed = json.loads(m.group(0))
                return parsed if isinstance(parsed, dict) else None
            except Exception:
                return None
    return None


class CallLLMClient:
    def __init__(self) -> None:
        self._gemini_client = None

    def is_configured(self, key_overrides: dict[str, str] | None = None) -> bool:
        ov = key_overrides or {}
        return bool(
            ov.get("gemini") or ov.get("openai") or ov.get("groq")
            or GEMINI_API_KEY or OPENAI_API_KEY or GROQ_API_KEY
        )

    def _get_gemini_client(self, api_key_override: str | None = None):
        if api_key_override:
            try:
                from google import genai
                return genai.Client(api_key=api_key_override)
            except Exception as e:
                logger.warning("Gemini override client init unavailable: %s", e)
                return None
        if self._gemini_client is not None:
            return self._gemini_client
        if not GEMINI_API_KEY:
            return None
        try:
            from google import genai
            self._gemini_client = genai.Client(api_key=GEMINI_API_KEY)
        except Exception as e:
            logger.warning("Gemini client init unavailable: %s", e)
            return None
        return self._gemini_client

    async def complete_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        max_tokens: int = 700,
        key_overrides: dict[str, str] | None = None,
    ) -> dict[str, Any] | None:
        text = await self.complete_text(
            system_prompt=f"{system_prompt}\nRespond ONLY with valid JSON.",
            user_prompt=user_prompt,
            max_tokens=max_tokens,
            temperature=0.2,
            json_mode=True,
            key_overrides=key_overrides,
        )
        return _extract_json_block(text or "")

    async def complete_text(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        max_tokens: int = 400,
        temperature: float = 0.25,
        json_mode: bool = False,
        key_overrides: dict[str, str] | None = None,
    ) -> str | None:
        ov = key_overrides or {}
        gemini_key = ov.get("gemini") or GEMINI_API_KEY
        openai_key = ov.get("openai") or OPENAI_API_KEY
        groq_key = ov.get("groq") or GROQ_API_KEY

        if LLM_PROVIDER == "groq" and groq_key:
            res = await self._openai_compat_chat(
                base_url="https://api.groq.com/openai/v1/chat/completions",
                api_key=groq_key,
                model=GROQ_MODEL,
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                max_tokens=max_tokens,
                temperature=temperature,
                json_mode=json_mode,
            )
            if res:
                return res
        if LLM_PROVIDER == "openai" and openai_key:
            res = await self._openai_compat_chat(
                base_url="https://api.openai.com/v1/chat/completions",
                api_key=openai_key,
                model=OPENAI_MODEL,
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                max_tokens=max_tokens,
                temperature=temperature,
                json_mode=json_mode,
            )
            if res:
                return res

        # Primary Gemini path with transient & model fallback
        client = self._get_gemini_client(api_key_override=ov.get("gemini") or None) if gemini_key else None
        if client is not None:
            candidates = [GEMINI_MODEL, "gemini-flash-latest"]
            seen: set[str] = set()
            for idx, model_name in enumerate(candidates):
                if not model_name or model_name in seen:
                    continue
                seen.add(model_name)
                try:
                    from google.genai import types as gtypes
                    cfg_kwargs: dict[str, Any] = {
                        "system_instruction": system_prompt,
                        "temperature": temperature,
                        "max_output_tokens": max_tokens,
                    }
                    if json_mode:
                        cfg_kwargs["response_mime_type"] = "application/json"
                    cfg = gtypes.GenerateContentConfig(**cfg_kwargs)
                    resp = await asyncio.wait_for(
                        client.aio.models.generate_content(
                            model=model_name,
                            contents=user_prompt,
                            config=cfg,
                        ),
                        timeout=8.5,
                    )
                    if resp.text and resp.text.strip():
                        return resp.text.strip()
                except asyncio.TimeoutError:
                    logger.warning("Gemini model %s timed out (>8.5s); falling back.", model_name)
                    continue
                except Exception as e:
                    msg = str(e)
                    if any(code in msg for code in ("429", "503", "404", "NOT_FOUND", "UNAVAILABLE")):
                        await asyncio.sleep(0.25 * (idx + 1))
                        continue
                    logger.warning("Gemini call error: %s", msg)
                    break

        # Secondary OpenAI/Groq fallback
        if groq_key:
            return await self._openai_compat_chat(
                base_url="https://api.groq.com/openai/v1/chat/completions",
                api_key=groq_key,
                model=GROQ_MODEL,
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                max_tokens=max_tokens,
                temperature=temperature,
                json_mode=json_mode,
            )
        if openai_key:
            return await self._openai_compat_chat(
                base_url="https://api.openai.com/v1/chat/completions",
                api_key=openai_key,
                model=OPENAI_MODEL,
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                max_tokens=max_tokens,
                temperature=temperature,
                json_mode=json_mode,
            )
        return None

    async def _openai_compat_chat(
        self,
        *,
        base_url: str,
        api_key: str,
        model: str,
        system_prompt: str,
        user_prompt: str,
        max_tokens: int,
        temperature: float,
        json_mode: bool,
    ) -> str | None:
        payload: dict[str, Any] = {
            "model": model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                r = await client.post(
                    base_url,
                    headers={"Authorization": f"Bearer {api_key}"},
                    json=payload,
                )
                r.raise_for_status()
                data = r.json()
                return (data.get("choices", [{}])[0].get("message", {}).get("content") or "").strip() or None
        except Exception as e:
            logger.warning("Compatible LLM request failed: %s", e)
            return None
