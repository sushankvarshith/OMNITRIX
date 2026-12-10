"""
Unified Multi-Provider Coding LLM Client for CODEPARTNER.
Supports Gemini, OpenAI, Anthropic, OpenRouter, and Ollama with structured tool calling and usage metering.
Never simulates responses or leaks credentials.
"""
from __future__ import annotations

import json
import logging
import time
import uuid
from typing import Any

import httpx

from codepartner.config import (
    ANTHROPIC_API_KEY,
    DEFAULT_ANTHROPIC_MODEL,
    DEFAULT_GEMINI_MODEL,
    DEFAULT_OPENAI_MODEL,
    DEFAULT_OPENROUTER_MODEL,
    GEMINI_API_KEY,
    OLLAMA_BASE_URL,
    OLLAMA_MODEL,
    OPENAI_API_KEY,
    OPENROUTER_API_KEY,
)
from codepartner.security import redact_secrets

logger = logging.getLogger("codepartner.providers.llm")


def parse_model_id(model_id: str) -> tuple[str, str]:
    raw = (model_id or "").strip()
    if "/" in raw:
        prov, mod = raw.split("/", 1)
        return prov.lower().strip(), mod.strip()
    return "gemini", raw or DEFAULT_GEMINI_MODEL


class CodeLLMClient:
    def __init__(self) -> None:
        self._http_client: httpx.AsyncClient | None = None
        self._gemini_models_cache: tuple[float, list[str]] | None = None

    def _client(self, timeout: float = 45.0) -> httpx.AsyncClient:
        if self._http_client is None or self._http_client.is_closed:
            self._http_client = httpx.AsyncClient(
                timeout=timeout,
                limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
            )
        return self._http_client

    async def discover_gemini_models(self, api_key: str | None = None) -> list[str]:
        key = api_key or GEMINI_API_KEY
        if not key:
            return []
        now = time.monotonic()
        if self._gemini_models_cache and (now - self._gemini_models_cache[0]) < 600.0:
            return self._gemini_models_cache[1]
        try:
            r = await self._client(6.0).get(f"https://generativelanguage.googleapis.com/v1beta/models?key={key}")
            if r.status_code >= 400:
                return [DEFAULT_GEMINI_MODEL]
            models = [
                str(m.get("name", "")).replace("models/", "")
                for m in (r.json().get("models") or [])
                if "generateContent" in (m.get("supportedGenerationMethods") or [])
                and "gemini" in str(m.get("name", "")).lower()
            ]
            self._gemini_models_cache = (now, models or [DEFAULT_GEMINI_MODEL])
            return self._gemini_models_cache[1]
        except Exception:
            return [DEFAULT_GEMINI_MODEL]

    def resolve_credential(
        self,
        provider: str,
        byok_key: str | None = None,
    ) -> tuple[str, bool, str]:
        """Returns (api_key_or_url, is_byok, default_model)."""
        p = provider.lower()
        if byok_key:
            defaults = {
                "gemini": DEFAULT_GEMINI_MODEL,
                "openai": DEFAULT_OPENAI_MODEL,
                "anthropic": DEFAULT_ANTHROPIC_MODEL,
                "openrouter": DEFAULT_OPENROUTER_MODEL,
                "ollama": OLLAMA_MODEL,
            }
            return byok_key, True, defaults.get(p, DEFAULT_GEMINI_MODEL)
        if p == "gemini":
            return GEMINI_API_KEY, False, DEFAULT_GEMINI_MODEL
        if p == "openai":
            return OPENAI_API_KEY, False, DEFAULT_OPENAI_MODEL
        if p == "anthropic":
            return ANTHROPIC_API_KEY, False, DEFAULT_ANTHROPIC_MODEL
        if p == "openrouter":
            return OPENROUTER_API_KEY, False, DEFAULT_OPENROUTER_MODEL
        if p == "ollama":
            return OLLAMA_BASE_URL, False, OLLAMA_MODEL
        return "", False, DEFAULT_GEMINI_MODEL

    async def complete_turn(
        self,
        *,
        model_id: str,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        byok_key: str | None = None,
        timeout: float = 45.0,
    ) -> dict[str, Any]:
        """
        Execute one LLM reasoning turn supporting function/tool calls across Gemini, OpenAI, Anthropic, OpenRouter, Ollama.
        Returns normalized:
          { ok, text, tool_calls: [{id, name, args}], tokens_in, tokens_out, cost_usd, provider, model, error }
        """
        provider, model = parse_model_id(model_id)
        cred, _, default_mod = self.resolve_credential(provider, byok_key)
        model = model or default_mod
        if not cred:
            return {
                "ok": False,
                "text": "",
                "tool_calls": [],
                "tokens_in": 0,
                "tokens_out": 0,
                "cost_usd": 0.0,
                "provider": provider,
                "model": model,
                "error": f"Provider '{provider}' is not configured. Add {provider.upper()} credentials on the server or connect a BYOK key in Settings.",
            }

        try:
            if provider == "gemini":
                # Model aliases can become unavailable while an account still
                # has Gemini access. Discover a compatible generateContent
                # model and retry only provider-not-found responses.
                candidates = [model]
                for candidate in await self.discover_gemini_models(byok_key):
                    if candidate not in candidates:
                        candidates.append(candidate)
                last_error: Exception | None = None
                for candidate in candidates[:4]:
                    try:
                        return await self._call_gemini(cred, candidate, system_prompt, messages, tools or [], timeout)
                    except RuntimeError as exc:
                        last_error = exc
                        if "HTTP 404" not in str(exc):
                            raise
                raise last_error or RuntimeError("No compatible Gemini model was available.")
            if provider in {"openai", "openrouter"}:
                base_url = "https://openrouter.ai/api/v1" if provider == "openrouter" else "https://api.openai.com/v1"
                return await self._call_openai_compat(base_url, cred, provider, model, system_prompt, messages, tools or [], timeout)
            if provider == "anthropic":
                return await self._call_anthropic(cred, model, system_prompt, messages, tools or [], timeout)
            if provider == "ollama":
                return await self._call_ollama(cred, model, system_prompt, messages, tools or [], timeout)
            return {"ok": False, "text": "", "tool_calls": [], "tokens_in": 0, "tokens_out": 0, "cost_usd": 0.0, "provider": provider, "model": model, "error": f"Unsupported provider: {provider}"}
        except Exception as e:
            msg = redact_secrets(str(e))
            logger.warning("LLM %s/%s failed: %s", provider, model, msg)
            return {
                "ok": False,
                "text": "",
                "tool_calls": [],
                "tokens_in": 0,
                "tokens_out": 0,
                "cost_usd": 0.0,
                "provider": provider,
                "model": model,
                "error": msg,
            }

    async def _call_gemini(
        self,
        api_key: str,
        model: str,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        timeout: float,
    ) -> dict[str, Any]:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
        contents: list[dict[str, Any]] = []
        for m in messages:
            role = m.get("role", "user")
            if role == "assistant":
                parts: list[dict[str, Any]] = []
                if m.get("content"):
                    parts.append({"text": str(m["content"])})
                for tc in m.get("tool_calls") or []:
                    function_part: dict[str, Any] = {
                        "functionCall": {"name": tc["name"], "args": tc.get("args") or {}},
                    }
                    # Gemini 2.5/3 thinking models attach a signed thought
                    # marker to tool-call parts. It must be replayed exactly
                    # on the next turn; dropping it causes HTTP 400.
                    signature = tc.get("thought_signature") or tc.get("thoughtSignature")
                    if signature:
                        function_part["thoughtSignature"] = signature
                    parts.append(function_part)
                if parts:
                    contents.append({"role": "model", "parts": parts})
            elif role == "tool":
                contents.append({
                    "role": "user",
                    "parts": [{
                        "functionResponse": {
                            "name": m.get("name", "tool"),
                            "response": {"result": m.get("content", "")},
                        }
                    }],
                })
            else:
                user_parts: list[dict[str, Any]] = [{"text": str(m.get("content") or "")}]
                for att in m.get("attachments") or []:
                    if att.get("mime", "").startswith("image/") and att.get("base64"):
                        user_parts.append({"inlineData": {"mimeType": att["mime"], "data": att["base64"]}})
                contents.append({"role": "user", "parts": user_parts})

        body: dict[str, Any] = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": contents,
            "generationConfig": {"temperature": 0.2, "maxOutputTokens": 8192},
        }
        if tools:
            body["tools"] = [{
                "functionDeclarations": [
                    {
                        "name": t["name"],
                        "description": t["description"],
                        "parameters": t["parameters"],
                    }
                    for t in tools
                ]
            }]

        r = await self._client(timeout).post(url, json=body, timeout=timeout)
        if r.status_code >= 400:
            raise RuntimeError(f"Gemini HTTP {r.status_code}: {r.text[:300]}")
        data = r.json()

        cands = data.get("candidates") or []
        parts = (cands[0].get("content") or {}).get("parts") or [] if cands else []
        text_chunks: list[str] = []
        tool_calls: list[dict[str, Any]] = []
        for p in parts:
            if "text" in p and p["text"]:
                text_chunks.append(p["text"])
            elif "functionCall" in p:
                fc = p["functionCall"]
                signature = p.get("thoughtSignature") or p.get("thought_signature") or fc.get("thoughtSignature") or fc.get("thought_signature")
                tool_calls.append({
                    "id": f"tc_{uuid.uuid4().hex[:8]}",
                    "name": fc.get("name", ""),
                    "args": fc.get("args") or {},
                    **({"thought_signature": signature} if signature else {}),
                })
        usage = data.get("usageMetadata") or {}
        tin = int(usage.get("promptTokenCount") or 0)
        tout = int(usage.get("candidatesTokenCount") or 0)
        cost = round((tin * 0.075 + tout * 0.30) / 1_000_000, 6)
        return {
            "ok": True,
            "text": "\n".join(text_chunks).strip(),
            "tool_calls": tool_calls,
            "tokens_in": tin,
            "tokens_out": tout,
            "cost_usd": cost,
            "provider": "gemini",
            "model": model,
            "error": "",
        }

    async def _call_openai_compat(
        self,
        base_url: str,
        api_key: str,
        provider: str,
        model: str,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        timeout: float,
    ) -> dict[str, Any]:
        oai_msgs: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
        for m in messages:
            role = m.get("role", "user")
            if role == "tool":
                oai_msgs.append({
                    "role": "tool",
                    "tool_call_id": m.get("tool_call_id") or "call_0",
                    "content": str(m.get("content") or ""),
                })
            elif role == "assistant" and m.get("tool_calls"):
                oai_msgs.append({
                    "role": "assistant",
                    "content": m.get("content") or None,
                    "tool_calls": [
                        {
                            "id": tc["id"],
                            "type": "function",
                            "function": {"name": tc["name"], "arguments": json.dumps(tc.get("args") or {})},
                        }
                        for tc in m["tool_calls"]
                    ],
                })
            else:
                oai_msgs.append({"role": role, "content": str(m.get("content") or "")})

        payload: dict[str, Any] = {"model": model, "messages": oai_msgs, "temperature": 0.2}
        if tools:
            payload["tools"] = [
                {"type": "function", "function": {"name": t["name"], "description": t["description"], "parameters": t["parameters"]}}
                for t in tools
            ]
        headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
        if provider == "openrouter":
            headers["HTTP-Referer"] = "https://omnitrix.local"
            headers["X-Title"] = "OMNITRIX CODEPARTNER"

        async with httpx.AsyncClient(timeout=timeout) as client:
            r = await client.post(f"{base_url}/chat/completions", headers=headers, json=payload)
            if r.status_code >= 400:
                raise RuntimeError(f"{provider} HTTP {r.status_code}: {r.text[:300]}")
            data = r.json()

        msg = ((data.get("choices") or [{}])[0]).get("message") or {}
        tool_calls = []
        for tc in msg.get("tool_calls") or []:
            fn = tc.get("function") or {}
            try:
                args = json.loads(fn.get("arguments") or "{}")
            except Exception:
                args = {}
            tool_calls.append({"id": tc.get("id") or f"tc_{uuid.uuid4().hex[:8]}", "name": fn.get("name", ""), "args": args})
        usage = data.get("usage") or {}
        tin = int(usage.get("prompt_tokens") or 0)
        tout = int(usage.get("completion_tokens") or 0)
        cost = round((tin * 0.15 + tout * 0.60) / 1_000_000, 6)
        return {
            "ok": True,
            "text": (msg.get("content") or "").strip(),
            "tool_calls": tool_calls,
            "tokens_in": tin,
            "tokens_out": tout,
            "cost_usd": cost,
            "provider": provider,
            "model": model,
            "error": "",
        }

    async def _call_anthropic(
        self,
        api_key: str,
        model: str,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        timeout: float,
    ) -> dict[str, Any]:
        ant_msgs: list[dict[str, Any]] = []
        for m in messages:
            role = m.get("role", "user")
            if role == "tool":
                ant_msgs.append({
                    "role": "user",
                    "content": [{"type": "tool_result", "tool_use_id": m.get("tool_call_id") or "tc_0", "content": str(m.get("content") or "")}],
                })
            elif role == "assistant" and m.get("tool_calls"):
                blocks: list[dict[str, Any]] = []
                if m.get("content"):
                    blocks.append({"type": "text", "text": str(m["content"])})
                for tc in m["tool_calls"]:
                    blocks.append({"type": "tool_use", "id": tc["id"], "name": tc["name"], "input": tc.get("args") or {}})
                ant_msgs.append({"role": "assistant", "content": blocks})
            else:
                ant_msgs.append({"role": "assistant" if role == "assistant" else "user", "content": str(m.get("content") or "")})

        payload: dict[str, Any] = {
            "model": model,
            "system": system_prompt,
            "messages": ant_msgs,
            "max_tokens": 4096,
        }
        if tools:
            payload["tools"] = [
                {"name": t["name"], "description": t["description"], "input_schema": t["parameters"]}
                for t in tools
            ]
        async with httpx.AsyncClient(timeout=timeout) as client:
            r = await client.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": api_key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                json=payload,
            )
            if r.status_code >= 400:
                raise RuntimeError(f"Anthropic HTTP {r.status_code}: {r.text[:300]}")
            data = r.json()

        texts, tool_calls = [], []
        for block in data.get("content") or []:
            if block.get("type") == "text":
                texts.append(block.get("text", ""))
            elif block.get("type") == "tool_use":
                tool_calls.append({"id": block.get("id", f"tc_{uuid.uuid4().hex[:8]}"), "name": block.get("name", ""), "args": block.get("input") or {}})
        usage = data.get("usage") or {}
        tin = int(usage.get("input_tokens") or 0)
        tout = int(usage.get("output_tokens") or 0)
        cost = round((tin * 3.0 + tout * 15.0) / 1_000_000, 6)
        return {
            "ok": True,
            "text": "\n".join(texts).strip(),
            "tool_calls": tool_calls,
            "tokens_in": tin,
            "tokens_out": tout,
            "cost_usd": cost,
            "provider": "anthropic",
            "model": model,
            "error": "",
        }

    async def _call_ollama(
        self,
        base_url: str,
        model: str,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        timeout: float,
    ) -> dict[str, Any]:
        ol_msgs = [{"role": "system", "content": system_prompt}]
        for m in messages:
            role = "user" if m.get("role") == "tool" else m.get("role", "user")
            ol_msgs.append({"role": role, "content": str(m.get("content") or "")})
        payload: dict[str, Any] = {"model": model, "messages": ol_msgs, "stream": False}
        if tools:
            payload["tools"] = [
                {"type": "function", "function": {"name": t["name"], "description": t["description"], "parameters": t["parameters"]}}
                for t in tools
            ]
        async with httpx.AsyncClient(timeout=timeout) as client:
            r = await client.post(f"{base_url.rstrip('/')}/api/chat", json=payload)
            if r.status_code >= 400:
                raise RuntimeError(f"Ollama HTTP {r.status_code}: {r.text[:250]}")
            data = r.json()
        msg = data.get("message") or {}
        tool_calls = []
        for tc in msg.get("tool_calls") or []:
            fn = tc.get("function") or {}
            tool_calls.append({"id": f"tc_{uuid.uuid4().hex[:8]}", "name": fn.get("name", ""), "args": fn.get("arguments") or {}})
        tin = int(data.get("prompt_eval_count") or 0)
        tout = int(data.get("eval_count") or 0)
        return {
            "ok": True,
            "text": (msg.get("content") or "").strip(),
            "tool_calls": tool_calls,
            "tokens_in": tin,
            "tokens_out": tout,
            "cost_usd": 0.0,
            "provider": "ollama",
            "model": model,
            "error": "",
        }
