"""
DANER OpenAI Provider - Adapted from JARVIS (MIT License)
OpenAI adapter with function calling for structured tool use.
"""
import json
import logging
from typing import Any

try:
    from openai import AsyncOpenAI
    HAS_OPENAI = True
except ImportError:
    HAS_OPENAI = False

from daner.config import OPENAI_API_KEY, OPENAI_MODEL
from daner.providers.base import (
    CloudProvider, SystemPrompt, TierSpec, Usage, ProviderError,
    ToolLoopResult, tool_result_text, parse_json_response,
)

logger = logging.getLogger("daner.providers.openai")


class OpenAIProvider:
    name = "openai"

    def __init__(self):
        self._client = None
        self._api_key = OPENAI_API_KEY
        if HAS_OPENAI and self._api_key:
            try:
                self._client = AsyncOpenAI(api_key=self._api_key)
            except Exception as e:
                logger.warning("OpenAI client init failed: %s", e)

    def is_configured(self) -> bool:
        return bool(self._api_key and self._client is not None)

    async def health(self) -> bool:
        if not self.is_configured():
            return False
        try:
            resp = await self._client.chat.completions.create(
                model=OPENAI_MODEL,
                messages=[{"role": "user", "content": "health check"}],
                max_tokens=5,
            )
            return bool(resp.choices[0].message.content)
        except Exception as e:
            logger.warning("OpenAI health check failed: %s", e)
            return False

    def _build_tools(self, tools: list[dict[str, Any]]) -> list[dict]:
        return [
            {
                "type": "function",
                "function": {
                    "name": t["name"],
                    "description": t.get("description", ""),
                    "parameters": t.get("input_schema", {"type": "object", "properties": {}}),
                },
            }
            for t in tools
        ]

    async def complete(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                       spec: TierSpec, json_schema: dict[str, Any] | None = None
                       ) -> tuple[str, Usage]:
        if not self.is_configured():
            raise ProviderError("OpenAI not configured. Set OPENAI_API_KEY.")

        oai_messages = [{"role": "system", "content": system.full}]
        for m in messages:
            oai_messages.append({"role": m["role"], "content": m["content"]})

        kwargs = {
            "model": spec.model or OPENAI_MODEL,
            "messages": oai_messages,
            "temperature": spec.temperature,
            "max_tokens": spec.max_output_tokens,
        }
        if json_schema:
            kwargs["response_format"] = {"type": "json_object", "json_schema": json_schema}

        try:
            resp = await self._client.chat.completions.create(**kwargs)
            text = resp.choices[0].message.content or ""
            usage = Usage(
                model=resp.model or OPENAI_MODEL,
                input_tokens=getattr(resp.usage, "prompt_tokens", 0),
                output_tokens=getattr(resp.usage, "completion_tokens", 0),
            )
            return text, usage
        except Exception as e:
            raise ProviderError(f"OpenAI complete failed: {e}") from e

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
            model=OPENAI_MODEL,
            max_output_tokens=2048 if tier == "brain" else 512,
            temperature=0.2 if tier == "fast" else 0.3,
        )
        text, _ = await self.complete(system=sys_prompt, messages=messages, spec=spec)
        return parse_json_response(text)

    async def describe_image(self, *, image_b64: str, media_type: str,
                             prompt: str, spec: TierSpec
                             ) -> tuple[str, Usage]:
        if not self.is_configured():
            raise ProviderError("OpenAI not configured.")
        try:
            resp = await self._client.chat.completions.create(
                model=spec.model or OPENAI_MODEL,
                messages=[{
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {"type": "image_url", "image_url": {"url": f"data:{media_type};base64,{image_b64}"}},
                    ],
                }],
                temperature=spec.temperature,
                max_tokens=spec.max_output_tokens,
            )
            text = resp.choices[0].message.content or ""
            usage = Usage(
                model=resp.model or OPENAI_MODEL,
                input_tokens=getattr(resp.usage, "prompt_tokens", 0),
                output_tokens=getattr(resp.usage, "completion_tokens", 0),
            )
            return text, usage
        except Exception as e:
            raise ProviderError(f"OpenAI describe_image failed: {e}") from e

    def stream(self, *, system: SystemPrompt, messages: list[dict[str, str]],
               spec: TierSpec, on_usage: Any
               ):
        raise NotImplementedError("OpenAI streaming not yet implemented in DANER backend.")

    async def run_tools(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                        tools: list[dict[str, Any]], executor: Any,
                        spec: TierSpec, max_iterations: int,
                        on_usage: Any
                        ) -> ToolLoopResult:
        if not self.is_configured():
            raise ProviderError("OpenAI not configured.")

        oai_tools = self._build_tools(tools)
        tool_map = {t["name"]: t for t in tools}

        oai_messages = [{"role": "system", "content": system.full}]
        for m in messages:
            oai_messages.append({"role": m["role"], "content": m["content"]})

        tool_calls_log: list[dict] = []
        iteration = 0

        while iteration < max_iterations:
            iteration += 1
            kwargs = {
                "model": spec.model or OPENAI_MODEL,
                "messages": oai_messages,
                "temperature": spec.temperature,
                "max_tokens": spec.max_output_tokens,
            }
            if oai_tools:
                kwargs["tools"] = oai_tools
                kwargs["tool_choice"] = "required" if iteration == 1 else "auto"

            try:
                resp = await self._client.chat.completions.create(**kwargs)
            except Exception as e:
                raise ProviderError(f"OpenAI tool loop failed: {e}") from e

            msg = resp.choices[0].message
            assistant_msg: dict[str, Any] = {"role": "assistant", "content": msg.content or ""}
            if msg.tool_calls:
                assistant_msg["tool_calls"] = [
                    {
                        "id": tc.id,
                        "type": "function",
                        "function": {"name": tc.function.name, "arguments": tc.function.arguments},
                    }
                    for tc in msg.tool_calls
                ]
            oai_messages.append(assistant_msg)

            if not msg.tool_calls:
                usage = Usage(
                    model=resp.model or OPENAI_MODEL,
                    input_tokens=getattr(resp.usage, "prompt_tokens", 0),
                    output_tokens=getattr(resp.usage, "completion_tokens", 0),
                )
                on_usage(usage)
                return ToolLoopResult(
                    text=msg.content or "I completed the task but did not produce a response.",
                    tool_calls=tool_calls_log,
                    completed=True,
                )

            for tc in msg.tool_calls:
                tool_name = tc.function.name
                tool_args = json.loads(tc.function.arguments) if tc.function.arguments else {}
                tool_args["trace_id"] = f"openai-{iteration}"

                result = await executor(tool_name, tool_args)

                tool_calls_log.append({
                    "name": tool_name,
                    "args": tool_args,
                    "result": result,
                })

                oai_messages.append({
                    "role": "tool",
                    "tool_call_id": tc.id,
                    "content": tool_result_text(result),
                })

        usage = Usage(model=spec.model or OPENAI_MODEL, input_tokens=0, output_tokens=0)
        on_usage(usage)
        return ToolLoopResult(
            text="Tool loop completed without a final response.",
            tool_calls=tool_calls_log,
            completed=iteration < max_iterations,
        )

    async def count_tokens(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                           spec: TierSpec, tools: list[dict[str, Any]] | None = None
                           ) -> int | None:
        return None