"""
DANER Intelligent Multi-Model Router
Selects the optimal execution tier/provider for each command without wasting latency or tokens.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from daner.config import ANTHROPIC_API_KEY, LLM_PROVIDER, OPENAI_API_KEY, PREFER_LOCAL


@dataclass(frozen=True)
class RouteDecision:
    route_type: str  # direct_fast | qa_direct | cloud_primary | cloud_reasoning | local
    tier: str        # fast | brain
    reason: str


class ModelRouter:
    """Route DANER commands across zero-LLM fast-paths, primary Flash, and reasoning models."""

    def __init__(self, primary_llm: Any = None) -> None:
        self.primary_llm = primary_llm
        self._reasoning_llm: Any = None

    def classify(self, command: str, *, fast_matched: bool = False, has_tools: bool = True) -> RouteDecision:
        if fast_matched:
            return RouteDecision("direct_fast", "fast", "Deterministic fast-path matched (<200ms, 0 LLM calls).")
        low = command.lower().strip()
        if not has_tools:
            return RouteDecision("qa_direct", "fast", "Pure Q&A routed directly without tool schemas.")
        if PREFER_LOCAL or LLM_PROVIDER == "ollama":
            return RouteDecision("local", "fast", "Local Ollama provider preferred.")
        complex_markers = (
            "analyze", "compare", "summarize", "report", "presentation", "spreadsheet",
            "refactor", "debug", "and then", "after that", "step by step",
        )
        if len(low) > 85 or any(m in low for m in complex_markers):
            return RouteDecision("cloud_reasoning", "brain", "Multi-step or analytical task routed to brain tier.")
        return RouteDecision("cloud_primary", "brain", "Standard tool-calling routed to primary fast cloud provider.")

    def select_provider(self, decision: RouteDecision) -> Any:
        """Return the configured LLM provider for this route without loading extra local models."""
        if decision.route_type == "cloud_reasoning":
            if self._reasoning_llm is not None:
                return self._reasoning_llm
            # Use primary provider unless user configured a dedicated secondary reasoning provider
            if LLM_PROVIDER == "gemini" and OPENAI_API_KEY and not self.primary_llm:
                from daner.providers import build_provider
                self._reasoning_llm = build_provider("openai")
                return self._reasoning_llm
        return self.primary_llm
