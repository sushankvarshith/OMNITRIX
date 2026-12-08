"""
DANER Ollama Provider - Local LLM fallback
"""
import json
import logging
from typing import Any

try:
    import httpx
    HAS_HTTPX = True
except ImportError:
    httpx = None  # type: ignore[assignment]
    HAS_HTTPX = False

from daner.config import OLLAMA_BASE_URL, OLLAMA_MODEL
from daner.providers.base import (
    CloudProvider, SystemPrompt, TierSpec, Usage, ProviderError,
    ToolLoopResult, tool_result_text, parse_json_response,
)

logger = logging.getLogger("daner.providers.ollama")


class OllamaProvider:
    name = "ollama"

    def __init__(self):
        self._base_url = OLLAMA_BASE_URL.rstrip("/")
        self._model = OLLAMA_MODEL
        self._client = httpx.AsyncClient(timeout=120.0) if HAS_HTTPX else None

    def is_configured(self) -> bool:
        return HAS_HTTPX  # Ollama may or may not be running; health check decides

    async def health(self) -> bool:
        try:
            resp = await self._client.get(f"{self._base_url}/api/tags")
            if resp.status_code != 200:
                return False
            models = resp.json().get("models", [])
            return any(m.get("name", "").split(":")[0] == self._model.split(":")[0] for m in models)
        except Exception:
            return False

    async def complete(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                       spec: TierSpec, json_schema: dict[str, Any] | None = None
                       ) -> tuple[str, Usage]:
        ollama_messages = [{"role": "system", "content": system.full}]
        for m in messages:
            ollama_messages.append({"role": m["role"], "content": m["content"]})

        payload = {
            "model": self._model,
            "messages": ollama_messages,
            "stream": False,
            "options": {
                "temperature": spec.temperature or 0.7,
                "num_predict": spec.max_output_tokens or 2048,
                "num_ctx": 4096,
            },
        }
        if json_schema:
            payload["format"] = json_schema

        try:
            resp = await self._client.post(f"{self._base_url}/api/chat", json=payload)
            resp.raise_for_status()
            data = resp.json()
            message = data.get("message", {})
            text = message.get("content", "") or ""
            usage = Usage(
                model=self._model,
                input_tokens=0,
                output_tokens=0,
            )
            return text, usage
        except Exception as e:
            raise ProviderError(f"Ollama complete failed: {e}") from e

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
            model=self._model,
            max_output_tokens=2048 if tier == "brain" else 512,
            temperature=0.2 if tier == "fast" else 0.3,
        )
        text, _ = await self.complete(system=sys_prompt, messages=messages, spec=spec, json_schema=json_schema)
        return parse_json_response(text)

    async def describe_image(self, *, image_b64: str, media_type: str,
                             prompt: str, spec: TierSpec
                             ) -> tuple[str, Usage]:
        raise ProviderError("Ollama describe_image not implemented.")

    def stream(self, *, system: SystemPrompt, messages: list[dict[str, str]],
               spec: TierSpec, on_usage: Any
               ):
        raise NotImplementedError("Ollama streaming not yet implemented.")

    async def run_tools(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                        tools: list[dict[str, Any]], executor: Any,
                        spec: TierSpec, max_iterations: int,
                        on_usage: Any
                        ) -> ToolLoopResult:
        # Ollama may not support native tool calling well; fall back to text generation
        # with tool descriptions in the prompt
        tool_desc = "\n".join(
            f"- {t['name']}: {t.get('description', '')}" for t in tools
        )
        system_full = system.full + f"\n\nAvailable tools:\n{tool_desc}\n\n"
        system_full += "When you need to use a tool, respond with JSON: {\"tool\": \"name\", \"args\": {}}"

        ollama_messages = [{"role": "system", "content": system_full}]
        for m in messages:
            ollama_messages.append({"role": m["role"], "content": m["content"]})

        tool_calls_log: list[dict] = []
        iteration = 0

        while iteration < max_iterations:
            iteration += 1
            payload = {
                "model": self._model,
                "messages": ollama_messages,
                "stream": False,
                "options": {
                    "temperature": spec.temperature or 0.7,
                    "num_predict": spec.max_output_tokens or 2048,
                },
            }
            try:
                resp = await self._client.post(f"{self._base_url}/api/chat", json=payload)
                resp.raise_for_status()
                data = resp.json()
                message = data.get("message", {})
                text = message.get("content", "") or ""
            except Exception as e:
                raise ProviderError(f"Ollama tool loop failed: {e}") from e

            ollama_messages.append({"role": "assistant", "content": text})

            # Try to parse tool call from response
            try:
                tool_request = json.loads(text)
                if isinstance(tool_request, dict) and "tool" in tool_request:
                    tool_name = tool_request["tool"]
                    tool_args = tool_request.get("args", {})
                    tool_args["trace_id"] = f"ollama-{iteration}"

                    result = await executor(tool_name, tool_args)
                    tool_calls_log.append({
                        "name": tool_name,
                        "args": tool_args,
                        "result": result,
                    })

                    ollama_messages.append({
                        "role": "user",
                        "content": f"Tool result: {tool_result_text(result)}",
                    })
                    continue
            except (json.JSONDecodeError, KeyError):
                pass

            # No tool call, return final response
            usage = Usage(model=self._model, input_tokens=0, output_tokens=0)
            on_usage(usage)
            return ToolLoopResult(
                text=text or "I completed the task but did not produce a response.",
                tool_calls=tool_calls_log,
                completed=True,
            )

        usage = Usage(model=self._model, input_tokens=0, output_tokens=0)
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