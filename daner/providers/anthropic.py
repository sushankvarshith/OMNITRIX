"""
DANER Anthropic Provider - Stub for future use
"""
import logging

from daner.providers.base import (
    CloudProvider, SystemPrompt, TierSpec, Usage, ProviderError,
    ToolLoopResult, tool_result_text,
)

logger = logging.getLogger("daner.providers.anthropic")


class AnthropicProvider:
    name = "anthropic"

    def __init__(self):
        self._api_key = None
        try:
            from daner.config import ANTHROPIC_API_KEY
            self._api_key = ANTHROPIC_API_KEY
        except Exception:
            pass

    def is_configured(self) -> bool:
        return bool(self._api_key)

    async def health(self) -> bool:
        return self.is_configured()

    async def complete(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                       spec: TierSpec, json_schema: dict | None = None
                       ) -> tuple[str, Usage]:
        raise ProviderError("Anthropic provider not yet implemented in DANER.")

    async def describe_image(self, *, image_b64: str, media_type: str,
                             prompt: str, spec: TierSpec
                             ) -> tuple[str, Usage]:
        raise ProviderError("Anthropic describe_image not implemented.")

    def stream(self, *, system: SystemPrompt, messages: list[dict[str, str]],
               spec: TierSpec, on_usage: Any
               ):
        raise NotImplementedError()

    async def run_tools(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                        tools: list[dict], executor: Any,
                        spec: TierSpec, max_iterations: int,
                        on_usage: Any
                        ) -> ToolLoopResult:
        raise ProviderError("Anthropic tool calling not implemented.")

    async def count_tokens(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                           spec: TierSpec, tools: list[dict] | None = None
                           ) -> int | None:
        return None