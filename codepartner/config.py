"""
CODEPARTNER configuration loader, model catalog, and provider readiness.
Loads server environment centrally; never exposes secrets to frontend clients.
"""
from __future__ import annotations

import os
import secrets
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent


def _load_env_file(path: Path) -> None:
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


_load_env_file(ROOT_DIR / ".env")
_load_env_file(ROOT_DIR / "codepartner" / ".env")


def _clean_secret(val: str) -> str:
    s = (val or "").strip()
    if not s:
        return ""
    low = s.lower()
    if low.startswith(("your_", "replace_", "placeholder", "changeme", "sk-your")):
        return ""
    return s


HOST = os.getenv("CODEPARTNER_HOST", "127.0.0.1")
PORT = int(os.getenv("CODEPARTNER_PORT", "8743"))
DATA_DIR = Path(os.getenv("CODEPARTNER_DATA_DIR", str(ROOT_DIR / "data")))
WORKSPACES_ROOT = Path(os.getenv("CODEPARTNER_WORKSPACES_ROOT", str(DATA_DIR / "codepartner_workspaces")))
SQLITE_PATH = Path(os.getenv("CODEPARTNER_DB_PATH", str(DATA_DIR / "codepartner.sqlite")))
SQLITE_PATH.parent.mkdir(parents=True, exist_ok=True)
WORKSPACES_ROOT.mkdir(parents=True, exist_ok=True)

INTERNAL_PROXY_SECRET = (
    os.getenv("CODEPARTNER_INTERNAL_SECRET")
    or os.getenv("CALL_RECEIVER_INTERNAL_SECRET")
    or ""
)
SECRET_ENCRYPTION_KEY = (
    os.getenv("CODEPARTNER_SECRET_KEY")
    or os.getenv("OMNITRIX_SECRET_KEY")
    or os.getenv("CALL_RECEIVER_SECRET_KEY")
    or INTERNAL_PROXY_SECRET
    or secrets.token_hex(32)
)

# Providers (Platform-managed server keys)
GEMINI_API_KEY = _clean_secret(os.getenv("GEMINI_API_KEY", ""))
OPENAI_API_KEY = _clean_secret(os.getenv("OPENAI_API_KEY", ""))
ANTHROPIC_API_KEY = _clean_secret(os.getenv("ANTHROPIC_API_KEY", ""))
OPENROUTER_API_KEY = _clean_secret(os.getenv("OPENROUTER_API_KEY", ""))
OLLAMA_BASE_URL = (os.getenv("OLLAMA_BASE_URL", "") or "").strip().rstrip("/")
OLLAMA_MODEL = os.getenv("CODEPARTNER_OLLAMA_MODEL", "qwen2.5-coder:7b")

DEFAULT_GEMINI_MODEL = os.getenv("CODEPARTNER_GEMINI_MODEL") or os.getenv("GEMINI_MODEL") or "gemini-3.5-flash-lite"
GEMINI_API_VERSION = os.getenv("GEMINI_API_VERSION", "v1")
os.environ.setdefault("GOOGLE_GENAI_API_VERSION", GEMINI_API_VERSION)
DEFAULT_OPENAI_MODEL = os.getenv("CODEPARTNER_OPENAI_MODEL") or "gpt-4o-mini"
DEFAULT_ANTHROPIC_MODEL = os.getenv("CODEPARTNER_ANTHROPIC_MODEL") or "claude-3-5-sonnet-latest"
DEFAULT_OPENROUTER_MODEL = os.getenv("CODEPARTNER_OPENROUTER_MODEL") or "anthropic/claude-3.5-sonnet"

# Reference OpenCode Server bridge (optional isolated `opencode serve` runtime)
OPENCODE_SERVER_URL = (os.getenv("OPENCODE_SERVER_URL", "") or "").strip().rstrip("/")
OPENCODE_SERVER_PASSWORD = _clean_secret(os.getenv("OPENCODE_SERVER_PASSWORD", ""))
OPENCODE_SERVER_USERNAME = os.getenv("OPENCODE_SERVER_USERNAME", "opencode")

# Sandbox & Quotas
DOCKER_SANDBOX_ENABLED = os.getenv("CODEPARTNER_DOCKER_SANDBOX", "false").lower() in {"1", "true", "yes"}
DEFAULT_DAILY_REQUESTS = int(os.getenv("CODEPARTNER_DAILY_REQUESTS", "120"))
DEFAULT_MONTHLY_TOKENS = int(os.getenv("CODEPARTNER_MONTHLY_TOKENS", "1500000"))
DEFAULT_MONTHLY_SPEND_USD = float(os.getenv("CODEPARTNER_MONTHLY_SPEND_USD", "10.0"))
RATE_LIMIT_RPM = int(os.getenv("CODEPARTNER_RATE_LIMIT_RPM", "180"))
MAX_AGENT_STEPS = int(os.getenv("CODEPARTNER_MAX_STEPS", "8"))

AGENT_MODES: list[dict[str, Any]] = [
    {"id": "agent", "label": "Agent", "summary": "Autonomous inspect, plan, edit, execute, test, and fix loop.", "mutating": True},
    {"id": "plan", "label": "Plan", "summary": "Analyze repository and output structured implementation plan (read-only).", "mutating": False},
    {"id": "ask", "label": "Ask", "summary": "Answer coding questions and explain code without modifying files.", "mutating": False},
    {"id": "debug", "label": "Debug", "summary": "Reproduce errors, diagnose root causes, patch, and re-verify.", "mutating": True},
    {"id": "learn", "label": "Learn", "summary": "Step-by-step teaching, hints, complexity analysis, and exercises.", "mutating": False},
    {"id": "review", "label": "Review", "summary": "Audit correctness, security, edge cases, and maintainability.", "mutating": False},
]


def get_model_catalog(user_providers: set[str] | None = None) -> list[dict[str, Any]]:
    byok = user_providers or set()
    return [
        {
            "id": f"gemini/{DEFAULT_GEMINI_MODEL}",
            "provider": "gemini",
            "model": DEFAULT_GEMINI_MODEL,
            "label": f"Gemini ({DEFAULT_GEMINI_MODEL})",
            "available": bool(GEMINI_API_KEY or "gemini" in byok),
            "platform_managed": bool(GEMINI_API_KEY),
            "byok": "gemini" in byok,
        },
        {
            "id": f"openai/{DEFAULT_OPENAI_MODEL}",
            "provider": "openai",
            "model": DEFAULT_OPENAI_MODEL,
            "label": f"OpenAI ({DEFAULT_OPENAI_MODEL})",
            "available": bool(OPENAI_API_KEY or "openai" in byok),
            "platform_managed": bool(OPENAI_API_KEY),
            "byok": "openai" in byok,
        },
        {
            "id": f"anthropic/{DEFAULT_ANTHROPIC_MODEL}",
            "provider": "anthropic",
            "model": DEFAULT_ANTHROPIC_MODEL,
            "label": f"Anthropic ({DEFAULT_ANTHROPIC_MODEL})",
            "available": bool(ANTHROPIC_API_KEY or "anthropic" in byok),
            "platform_managed": bool(ANTHROPIC_API_KEY),
            "byok": "anthropic" in byok,
        },
        {
            "id": f"openrouter/{DEFAULT_OPENROUTER_MODEL}",
            "provider": "openrouter",
            "model": DEFAULT_OPENROUTER_MODEL,
            "label": f"OpenRouter ({DEFAULT_OPENROUTER_MODEL})",
            "available": bool(OPENROUTER_API_KEY or "openrouter" in byok),
            "platform_managed": bool(OPENROUTER_API_KEY),
            "byok": "openrouter" in byok,
        },
        {
            "id": f"ollama/{OLLAMA_MODEL}",
            "provider": "ollama",
            "model": OLLAMA_MODEL,
            "label": f"Local Ollama ({OLLAMA_MODEL})",
            "available": bool(OLLAMA_BASE_URL or "ollama" in byok),
            "platform_managed": bool(OLLAMA_BASE_URL),
            "byok": "ollama" in byok,
        },
    ]


def get_engine_readiness(user_providers: set[str] | None = None) -> dict[str, Any]:
    models = get_model_catalog(user_providers)
    return {
        "service": "codepartner",
        "version": "1.0.0",
        "opencode_attribution": "https://github.com/anomalyco/opencode (MIT)",
        "opencode_server_configured": bool(OPENCODE_SERVER_URL),
        "runtime_isolation_mode": "docker_container" if DOCKER_SANDBOX_ENABLED else "development_process_sandbox",
        "any_model_available": any(m["available"] for m in models),
        "models": models,
        "modes": AGENT_MODES,
    }
