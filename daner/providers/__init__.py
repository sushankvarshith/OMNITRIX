"""DANER AI providers."""
from __future__ import annotations

from daner.config import LLM_PROVIDER
from daner.providers.base import CloudProvider


def build_provider(provider_name: str | None = None) -> CloudProvider:
    """Instantiate the configured LLM provider."""
    name = (provider_name or LLM_PROVIDER or "gemini").lower().strip()
    if name == "gemini":
        from daner.providers.gemini import GeminiProvider
        return GeminiProvider()
    if name == "openai":
        from daner.providers.openai import OpenAIProvider
        return OpenAIProvider()
    if name == "ollama":
        from daner.providers.ollama import OllamaProvider
        return OllamaProvider()
    raise ValueError(f"Unsupported LLM provider: {name}")
