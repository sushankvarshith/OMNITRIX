"""
DANER Provider Base - Adapted from JARVIS (MIT License)
Provider-neutral types for cloud LLM backends.
"""
from __future__ import annotations

from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, Protocol

ToolExecutor = Callable[[str, dict], Awaitable[Any]]
UsageSink = Callable[["Usage"], None]


@dataclass(frozen=True)
class SystemPrompt:
    static: str
    dynamic: str = ""

    @property
    def full(self) -> str:
        return self.static + self.dynamic


@dataclass(frozen=True)
class TierSpec:
    model: str
    max_output_tokens: int
    effort: str | None = None
    temperature: float | None = None


@dataclass
class Usage:
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0

    def cost(self, pricing: dict[str, float]) -> float:
        if not pricing:
            return 0.0
        return (
            self.input_tokens * pricing.get("input", 0)
            + self.output_tokens * pricing.get("output", 0)
            + self.cache_write_tokens * pricing.get("cache_write", 0)
            + self.cache_read_tokens * pricing.get("cache_read", 0)
        ) / 1_000_000


@dataclass
class ToolLoopResult:
    text: str
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    completed: bool = True


class ProviderError(RuntimeError):
    pass


class CloudProvider(Protocol):
    name: str

    def is_configured(self) -> bool: ...
    async def health(self) -> bool: ...
    async def complete(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                       spec: TierSpec, json_schema: dict[str, Any] | None = None
                       ) -> tuple[str, Usage]: ...
    async def describe_image(self, *, image_b64: str, media_type: str,
                             prompt: str, spec: TierSpec
                             ) -> tuple[str, Usage]: ...
    def stream(self, *, system: SystemPrompt, messages: list[dict[str, str]],
               spec: TierSpec, on_usage: UsageSink
               ) -> AsyncIterator[str]: ...
    async def run_tools(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                        tools: list[dict[str, Any]], executor: ToolExecutor,
                        spec: TierSpec, max_iterations: int,
                        on_usage: UsageSink
                        ) -> ToolLoopResult: ...
    async def count_tokens(self, *, system: SystemPrompt, messages: list[dict[str, str]],
                           spec: TierSpec, tools: list[dict[str, Any]] | None = None
                           ) -> int | None: ...


def tool_result_text(result: Any) -> str:
    if isinstance(result, str):
        text = result
    elif isinstance(result, list):
        parts = []
        for block in result:
            if isinstance(block, dict) and block.get("type") == "text":
                parts.append(str(block.get("text", "")))
            elif isinstance(block, dict) and block.get("type") == "image":
                parts.append("[image]")
            else:
                parts.append(str(block))
        text = "\n".join(parts)
    else:
        import json
        try:
            text = json.dumps(result, ensure_ascii=False, default=str)
        except (TypeError, ValueError):
            text = str(result)
    if len(text) > 8000:
        text = text[:8000] + "\n...[truncated]"
    return text


def parse_json_response(text: str) -> dict[str, Any] | None:
    """Parse JSON from an LLM response, stripping optional markdown code fences."""
    import json
    cleaned = (text or "").strip()
    if not cleaned:
        return None
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        cleaned = "\n".join(lines).strip()
    try:
        data = json.loads(cleaned)
        return data if isinstance(data, dict) else None
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end > start:
            try:
                data = json.loads(cleaned[start:end + 1])
                return data if isinstance(data, dict) else None
            except json.JSONDecodeError:
                return None
        return None
