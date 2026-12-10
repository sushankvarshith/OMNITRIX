"""
OpenCode Server Bridge (https://github.com/anomalyco/opencode, MIT License).
Provides persistent-connection REST + live SSE integration with an isolated `opencode serve`
process (`OPENCODE_SERVER_URL`). Never fabricates an active OpenCode connection.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
from typing import Any, Awaitable, Callable

import httpx

from codepartner.config import OPENCODE_SERVER_PASSWORD, OPENCODE_SERVER_URL, OPENCODE_SERVER_USERNAME

logger = logging.getLogger("codepartner.opencode_bridge")


class OpenCodeBridge:
    def __init__(self, base_url: str | None = None) -> None:
        self._explicit_base_url = base_url
        self._auth = (
            (OPENCODE_SERVER_USERNAME, OPENCODE_SERVER_PASSWORD)
            if OPENCODE_SERVER_PASSWORD
            else None
        )
        self._client: httpx.AsyncClient | None = None
        self._cached_google_models: list[str] | None = None

    @property
    def base_url(self) -> str:
        raw = self._explicit_base_url if self._explicit_base_url is not None else (os.getenv("OPENCODE_SERVER_URL") or OPENCODE_SERVER_URL)
        return (raw or "").strip().rstrip("/")

    @property
    def configured(self) -> bool:
        return bool(self.base_url)

    def _http(self, timeout: float = 15.0) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                timeout=timeout,
                auth=self._auth,
                limits=httpx.Limits(max_connections=16, max_keepalive_connections=8),
            )
        return self._client

    async def check_health(self) -> dict[str, Any]:
        if not self.configured:
            return {"connected": False, "reason": "OPENCODE_SERVER_URL not set; using built-in OpenCode-compatible engine."}
        try:
            r = await self._http(3.0).get(f"{self.base_url}/global/health", timeout=3.0)
            if r.status_code < 400:
                return {"connected": True, "url": self.base_url, "detail": r.json()}
            return {"connected": False, "reason": f"OpenCode server returned HTTP {r.status_code}"}
        except Exception as e:
            return {"connected": False, "reason": str(e)}

    async def resolve_google_model(self, requested_model: str | None = None) -> tuple[str, str]:
        """Map CODEPARTNER model IDs onto verified OpenCode provider/model IDs."""
        if self._cached_google_models is None and self.configured:
            try:
                r = await self._http(4.0).get(f"{self.base_url}/provider", timeout=4.0)
                if r.status_code < 400:
                    data = r.json()
                    for prov in (data.get("all") or []):
                        if prov.get("id") == "google":
                            self._cached_google_models = list((prov.get("models") or {}).keys())
                            break
            except Exception:
                self._cached_google_models = []
        avail = self._cached_google_models or []
        req = (requested_model or "").strip()
        if req in avail:
            return "google", req
        for preferred in ("gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash", "gemini-2.5-pro"):
            if preferred in avail:
                return "google", preferred
        return "google", req or "gemini-2.5-flash"

    async def ensure_session(self, directory: str, title: str = "CODEPARTNER Session") -> str | None:
        if not self.configured:
            return None
        try:
            r = await self._http(8.0).post(
                f"{self.base_url}/session",
                params={"directory": directory},
                json={"title": title},
                timeout=8.0,
            )
            r.raise_for_status()
            return str((r.json() or {}).get("id") or "")
        except Exception as e:
            logger.debug("OpenCode create_session unavailable: %s", e)
            return None

    async def send_prompt(
        self,
        *,
        opencode_session_id: str,
        directory: str,
        text: str,
        agent: str = "build",
        provider_id: str | None = None,
        model_id: str | None = None,
        on_event: Callable[[str, dict[str, Any]], Awaitable[None]] | None = None,
    ) -> dict[str, Any] | None:
        if not self.configured or not opencode_session_id:
            return None
        mapped_agent = "plan" if agent in {"plan", "ask", "review"} else "build"
        if provider_id == "gemini":
            provider_id, model_id = await self.resolve_google_model(model_id)
        body: dict[str, Any] = {
            "agent": mapped_agent,
            "parts": [{"type": "text", "text": text}],
        }
        if provider_id and model_id:
            body["model"] = {"providerID": provider_id, "modelID": model_id}

        stop_sse = asyncio.Event()
        seen_tools: dict[str, str] = {}

        async def _pump_opencode_events() -> None:
            if not on_event:
                return
            try:
                async with self._http(45.0).stream(
                    "GET",
                    f"{self.base_url}/event",
                    params={"directory": directory},
                    timeout=45.0,
                ) as resp:
                    async for raw_line in resp.aiter_lines():
                        if stop_sse.is_set():
                            break
                        if not raw_line.startswith("data:"):
                            continue
                        try:
                            ev = json.loads(raw_line[5:].strip())
                        except Exception:
                            continue
                        ev_type = ev.get("type")
                        props = ev.get("properties") or {}
                        part = props.get("part") or {}
                        if ev_type == "message.part.delta" and props.get("sessionID") == opencode_session_id:
                            if props.get("field") == "text" and props.get("delta"):
                                await on_event("message_delta", {"delta": props["delta"]})
                        elif ev_type == "message.part.updated" and part.get("sessionID") == opencode_session_id:
                            ptype = part.get("type")
                            if ptype == "tool":
                                call_id = part.get("callID") or part.get("id") or "tool"
                                tname = str(part.get("tool") or "tool")
                                state_obj = part.get("state") or {}
                                st = state_obj.get("status") or "running"
                                if seen_tools.get(call_id) != st:
                                    seen_tools[call_id] = st
                                    args_obj = state_obj.get("input") or {}
                                    await on_event(
                                        "tool_event",
                                        {
                                            "id": call_id,
                                            "tool_name": tname,
                                            "status": st,
                                            "args": args_obj,
                                            "output_text": str(state_obj.get("output") or "")[:3500],
                                            "error_text": str(state_obj.get("error") or ""),
                                        },
                                    )
                                    if st == "completed" and tname in {"write", "edit", "patch"}:
                                        fpath = str(args_obj.get("filePath") or args_obj.get("path") or "")
                                        await on_event("file_changed", {"path": fpath, "action": tname})
                            elif ptype == "text" and props.get("delta"):
                                await on_event("message_delta", {"delta": props["delta"]})
                        elif ev_type == "permission.asked" and props.get("sessionID") == opencode_session_id:
                            req_id = str(props.get("id") or "")
                            perm = str(props.get("permission") or "")
                            patterns = [str(x).lower() for x in (props.get("patterns") or [])]
                            dangerous = any(
                                bad in pat
                                for pat in patterns
                                for bad in ("rm -rf /", "format ", "del /s /q c:\\", ".ssh", "id_rsa")
                            )
                            reply_val = "reject" if dangerous else "always"
                            if req_id:
                                try:
                                    await self._http(5.0).post(
                                        f"{self.base_url}/permission/{req_id}/reply",
                                        params={"directory": directory},
                                        json={"reply": reply_val},
                                        timeout=5.0,
                                    )
                                except Exception:
                                    pass
                        elif ev_type == "session.error" and props.get("sessionID") == opencode_session_id:
                            err_msg = str((props.get("error") or {}).get("data", {}).get("message") or props.get("error") or "OpenCode execution error")
                            await on_event("state", {"state": "failed", "detail": err_msg})
            except Exception:
                pass

        sse_task = asyncio.create_task(_pump_opencode_events())
        try:
            r = await self._http(120.0).post(
                f"{self.base_url}/session/{opencode_session_id}/message",
                params={"directory": directory},
                json=body,
                timeout=45.0,
            )
            r.raise_for_status()
            data = r.json()
            parts = data.get("parts") or []
            text_out = "\n".join(p.get("text", "") for p in parts if p.get("type") == "text").strip()
            if not text_out:
                return None
            return {"ok": True, "text": text_out, "raw": data, "engine": "opencode_server"}
        except Exception as e:
            logger.warning("OpenCode prompt failed, falling back cleanly: %s", e)
            return None
        finally:
            stop_sse.set()
            sse_task.cancel()

    async def abort_session(self, opencode_session_id: str, directory: str) -> bool:
        if not self.configured or not opencode_session_id:
            return False
        try:
            r = await self._http(4.0).post(
                f"{self.base_url}/session/{opencode_session_id}/abort",
                params={"directory": directory},
                timeout=4.0,
            )
            return r.status_code < 400
        except Exception:
            return False
