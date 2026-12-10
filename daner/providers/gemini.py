"""
DANER Gemini Provider - Adapted from JARVIS (MIT License)
Google Gemini adapter using function-calling for structured tool calls.
"""
import asyncio
import importlib.util
import json
import logging
from typing import Any

genai = None
genai_types = None
HAS_GENAI = importlib.util.find_spec("google.genai") is not None

from daner.config import GEMINI_API_KEY, GEMINI_MODEL
from daner.providers.base import (
    CloudProvider, SystemPrompt, TierSpec, Usage, ProviderError,
    ToolLoopResult, tool_result_text, parse_json_response,
)

logger = logging.getLogger("daner.providers.gemini")


class GeminiProvider:
    name = "gemini"

    def __init__(self):
        self._client = None
        self._api_key = GEMINI_API_KEY

    def _ensure_client(self):
        global genai, genai_types, HAS_GENAI
        if self._client is not None:
            return self._client
        if not self._api_key:
            return None
        try:
            if genai is None or genai_types is None:
                from google import genai as _genai
                from google.genai import types as _genai_types
                genai = _genai
                genai_types = _genai_types
                HAS_GENAI = True
            self._client = genai.Client(api_key=self._api_key)
        except Exception as e:
            logger.warning("Gemini client init failed: %s", e)
            HAS_GENAI = False
        return self._client

    def is_configured(self) -> bool:
        return bool(self._api_key and (self._client is not None or HAS_GENAI))

    async def _generate_with_retry(self, *, model: str, contents: Any, config: Any):
        """Call Gemini generate_content with retry + model fallback on transient 429/503."""
        client = self._ensure_client()
        if client is None:
            raise ProviderError("Gemini not configured. Set GEMINI_API_KEY.")
        candidates = [model or GEMINI_MODEL]
        for fb in ("gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.1-flash-lite", "gemini-3.1-flash-lite-preview", "gemini-flash-latest"):
            if fb not in candidates:
                candidates.append(fb)
        last_err: Exception | None = None
        for attempt, m in enumerate(candidates):
            try:
                return await client.aio.models.generate_content(
                    model=m, contents=contents, config=config
                )
            except Exception as e:
                last_err = e
                msg = str(e)
                if any(tok in msg for tok in ("503", "UNAVAILABLE", "429", "RESOURCE_EXHAUSTED", "404", "NOT_FOUND")):
                    await asyncio.sleep(0.4 * (attempt + 1))
                    continue
                raise
        raise last_err  # type: ignore[misc]

    async def health(self) -> bool:
        client = self._ensure_client()
        if client is None:
            return False
        try:
            resp = await client.aio.models.generate_content(
                model=GEMINI_MODEL,
                contents="health check",
                config={"temperature": 0, "max_output_tokens": 10},
            )
            return bool(resp.text)
        except Exception as e:
            logger.warning("Gemini health check failed: %s", e)
            return False

    def _build_tools(self, tools: list[dict[str, Any]]) -> list[dict]:
        """Convert tool schemas to Gemini function declarations."""
        declarations = []
        for t in tools:
            name = t.get("name") or t.get("tool_id")
            if not name:
                continue
            decl = {
                "name": name,
                "description": t.get("description", ""),
                "parameters": t.get("input_schema", {"type": "object", "properties": {}}),
            }
            declarations.append(decl)
        return [{"function_declarations": declarations}] if declarations else []

    async def complete(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                       spec: TierSpec, json_schema: dict[str, Any] | None = None
                       ) -> tuple[str, Usage]:
        if not self._ensure_client():
            raise ProviderError("Gemini not configured. Set GEMINI_API_KEY.")

        contents = []
        for m in messages:
            role = "user" if m["role"] == "user" else "model"
            contents.append(genai_types.Content(
                role=role,
                parts=[genai_types.Part.from_text(text=m["content"])]
            ))

        config = genai_types.GenerateContentConfig(
            system_instruction=system.full,
            temperature=spec.temperature,
            max_output_tokens=spec.max_output_tokens,
        )
        if json_schema:
            config.response_mime_type = "application/json"
            config.response_schema = json_schema

        try:
            resp = await self._generate_with_retry(
                model=spec.model or GEMINI_MODEL,
                contents=contents,
                config=config,
            )
            text = resp.text or ""
            usage = Usage(
                model=spec.model or GEMINI_MODEL,
                input_tokens=getattr(resp.usage_metadata, "prompt_token_count", 0),
                output_tokens=getattr(resp.usage_metadata, "candidates_token_count", 0),
            )
            return text, usage
        except Exception as e:
            raise ProviderError(f"Gemini complete failed: {e}") from e

    async def chat_json(self, prompt: str, json_schema: dict[str, Any] | None = None,
                        *, tier: str = "brain",
                        system_prompt_override: str | None = None,
                        conversation_history: list[dict[str, str]] | None = None
                        ) -> dict[str, Any] | None:
        """Complete a prompt and parse the structured JSON response."""
        sys_prompt = SystemPrompt(static=system_prompt_override or "Respond strictly with valid JSON.")
        messages = list(conversation_history or [])
        messages.append({"role": "user", "content": prompt})
        spec = TierSpec(
            model=GEMINI_MODEL,
            max_output_tokens=2048 if tier == "brain" else 512,
            temperature=0.2 if tier == "fast" else 0.3,
        )
        text, _ = await self.complete(system=sys_prompt, messages=messages, spec=spec, json_schema=json_schema)
        return parse_json_response(text)

    async def describe_image(self, *, image_b64: str, media_type: str,
                             prompt: str, spec: TierSpec
                             ) -> tuple[str, Usage]:
        client = self._ensure_client()
        if client is None:
            raise ProviderError("Gemini not configured.")
        try:
            resp = await client.aio.models.generate_content(
                model=spec.model or GEMINI_MODEL,
                contents=[
                    genai_types.Part.from_bytes(
                        data=__import__("base64").b64decode(image_b64),
                        mime_type=media_type,
                    ),
                    genai_types.Part.from_text(text=prompt),
                ],
                config=genai_types.GenerateContentConfig(
                    temperature=spec.temperature,
                    max_output_tokens=spec.max_output_tokens,
                ),
            )
            text = resp.text or ""
            usage = Usage(
                model=spec.model or GEMINI_MODEL,
                input_tokens=getattr(resp.usage_metadata, "prompt_token_count", 0),
                output_tokens=getattr(resp.usage_metadata, "candidates_token_count", 0),
            )
            return text, usage
        except Exception as e:
            raise ProviderError(f"Gemini describe_image failed: {e}") from e

    def stream(self, *, system: SystemPrompt, messages: list[dict[str, str]],
               spec: TierSpec, on_usage: Any
               ):
        raise NotImplementedError("Gemini streaming not yet implemented in DANER backend.")

    async def run_tools(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                        tools: list[dict[str, Any]], executor: Any,
                        spec: TierSpec, max_iterations: int,
                        on_usage: Any
                        ) -> ToolLoopResult:
        """Run agentic tool-use loop with Gemini function calling."""
        if not self._ensure_client():
            raise ProviderError("Gemini not configured.")

        tool_decls = self._build_tools(tools)
        tool_map = {(t.get("name") or t.get("tool_id")): t for t in tools if (t.get("name") or t.get("tool_id"))}

        # Build conversation
        contents = []
        for m in messages:
            role = "user" if m["role"] == "user" else "model"
            contents.append(genai_types.Content(
                role=role,
                parts=[genai_types.Part.from_text(text=m["content"])]
            ))

        config = genai_types.GenerateContentConfig(
            system_instruction=system.full,
            temperature=spec.temperature,
            max_output_tokens=spec.max_output_tokens,
            tools=tool_decls if tool_decls else None,
        )

        tool_calls_log: list[dict] = []
        iteration = 0

        while iteration < max_iterations:
            iteration += 1
            try:
                resp = await self._generate_with_retry(
                    model=spec.model or GEMINI_MODEL,
                    contents=contents,
                    config=config,
                )
            except Exception as e:
                raise ProviderError(f"Gemini tool loop failed: {e}") from e

            if not resp.candidates:
                break

            candidate = resp.candidates[0]
            response_parts = candidate.content.parts if candidate.content else []

            # Collect text parts and function calls
            text_parts = []
            function_calls = []
            for part in response_parts:
                if part.text:
                    text_parts.append(part.text)
                if part.function_call:
                    fc = part.function_call
                    function_calls.append({
                        "name": fc.name,
                        "args": dict(fc.args) if fc.args else {},
                    })

            model_text = " ".join(text_parts)
            # google-genai <=1.46 stores thought_signature as base64 ASCII bytes and re-encodes
            # on JSON serialization; decode once when valid base64 so Gemini validates it cleanly.
            if candidate.content and candidate.content.parts:
                import base64
                for p in candidate.content.parts:
                    sig = getattr(p, "thought_signature", None)
                    if isinstance(sig, (bytes, bytearray)):
                        try:
                            p.thought_signature = base64.b64decode(sig, validate=True)
                        except Exception:
                            pass
            contents.append(candidate.content)

            if not function_calls:
                # No more tool calls, return final response
                usage = Usage(
                    model=spec.model or GEMINI_MODEL,
                    input_tokens=getattr(resp.usage_metadata, "prompt_token_count", 0),
                    output_tokens=getattr(resp.usage_metadata, "candidates_token_count", 0),
                )
                on_usage(usage)
                return ToolLoopResult(
                    text=model_text or "I completed the task but did not produce a response.",
                    tool_calls=tool_calls_log,
                    completed=True,
                )

            # Execute function calls concurrently for faster multi-tool execution
            async def _run_one(fc: dict) -> tuple[str, dict, Any]:
                t_name = fc["name"]
                t_args = dict(fc["args"])
                t_args["trace_id"] = f"gemini-{iteration}"
                self._emit_progress(f"Calling {t_name}...")
                res = await executor(t_name, t_args)
                return t_name, t_args, res

            executed = await asyncio.gather(*(_run_one(fc) for fc in function_calls))
            fn_response_parts = []
            for tool_name, tool_args, result in executed:
                tool_calls_log.append({
                    "name": tool_name,
                    "args": tool_args,
                    "result": result,
                })
                fn_response_parts.append(
                    genai_types.Part.from_function_response(
                        name=tool_name,
                        response={"result": tool_result_text(result)},
                    )
                )

            contents.append(genai_types.Content(role="user", parts=fn_response_parts))

            # Continue loop for next iteration
            config.tools = tool_decls if tool_decls else None

        usage = Usage(model=spec.model or GEMINI_MODEL, input_tokens=0, output_tokens=0)
        on_usage(usage)
        return ToolLoopResult(
            text=model_text or "Tool loop completed without a final response.",
            tool_calls=tool_calls_log,
            completed=iteration < max_iterations,
        )

    def _emit_progress(self, message: str) -> None:
        # Progress events are emitted via the executor's event system
        pass

    async def count_tokens(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                           spec: TierSpec, tools: list[dict[str, Any]] | None = None
                           ) -> int | None:
        try:
            client = self._ensure_client()
            if client is None:
                return None
            resp = await client.aio.models.count_tokens(
                model=spec.model or GEMINI_MODEL,
                contents=[genai_types.Content(
                    role="user",
                    parts=[genai_types.Part.from_text(text=m["content"])]
                ) for m in messages],
            )
            return getattr(resp, "total_tokens", None)
        except Exception:
            return None
