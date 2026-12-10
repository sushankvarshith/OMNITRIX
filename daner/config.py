"""
DANER Configuration for OMNITRIX Platform
========================================
Adapted from JARVIS (MIT License) - see THIRD_PARTY_NOTICES.md
Windows-compatible configuration for NVIDIA RTX 4050 6GB environment.
"""
import os
from pathlib import Path
from typing import Optional

DANER_HOME = Path(__file__).resolve().parent.parent


def _load_env_file(env_path: Path) -> None:
    """Load key=value pairs from a .env file into os.environ if not already set."""
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_env_file(DANER_HOME / "daner" / ".env")
_load_env_file(DANER_HOME / ".env")

DATA_DIR = Path(os.getenv("DANER_DATA_DIR", DANER_HOME / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)

# ── Model providers ──
LLM_PROVIDER = os.getenv("DANER_LLM_PROVIDER", "gemini")  # gemini, openai, anthropic, ollama
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
GEMINI_API_VERSION = os.getenv("GEMINI_API_VERSION", "v1")
os.environ.setdefault("GOOGLE_GENAI_API_VERSION", GEMINI_API_VERSION)
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4o")
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
ANTHROPIC_MODEL = os.getenv("ANTHROPIC_MODEL", "claude-3-5-sonnet-20241022")
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.1:8b")
PREFER_LOCAL = os.getenv("DANER_PREFER_LOCAL", "false").lower() in {"1", "true", "yes"}

# ── Performance (RTX 4050 6GB) ──
LAZY_LOAD_MODELS = os.getenv("DANER_LAZY_LOAD", "true").lower() in {"1", "true", "yes"}
GPU_ACCELERATION = os.getenv("DANER_GPU", "true").lower() in {"1", "true", "yes"}
MAX_TOOL_ITERATIONS = int(os.getenv("DANER_MAX_TOOL_ITERATIONS", "10"))
TOOL_TIMEOUT_SECONDS = int(os.getenv("DANER_TOOL_TIMEOUT", "120"))
MAX_SUBTASKS = int(os.getenv("DANER_MAX_SUBTASKS", "8"))

# ── Voice ──
STT_ENGINE = os.getenv("DANER_STT", "browser")  # browser, moonshine, faster-whisper, whisper
TTS_ENGINE = os.getenv("DANER_TTS", "browser")  # browser, edge-tts, kokoro
WAKE_WORD = os.getenv("DANER_WAKE_WORD", "Hey DANER")
WAKE_WORD_ENABLED = os.getenv("DANER_WAKE_WORD_ENABLED", "false").lower() in {"1", "true", "yes"}
VOICE_VAD_ENABLED = os.getenv("DANER_VAD", "true").lower() in {"1", "true", "yes"}
BARGE_IN_ENABLED = os.getenv("DANER_BARGE_IN", "false").lower() in {"1", "true", "yes"}

# ── Browser automation ──
BROWSER_PROFILE_DIR = DATA_DIR / "browser-profile"
BROWSER_PROFILE_DIR.mkdir(parents=True, exist_ok=True)
PLAYWRIGHT_HEADLESS = os.getenv("DANER_BROWSER_HEADLESS", "true").lower() in {"1", "true", "yes"}
BROWSER_TIMEOUT_MS = int(os.getenv("DANER_BROWSER_TIMEOUT", "30000"))

# ── Desktop automation (Windows) ──
DESKTOP_AUTOMATION_ENABLED = os.getenv("DANER_DESKTOP", "true").lower() in {"1", "true", "yes"}
AUTHORIZED_APPS = {
    "chrome": ["Google Chrome", "chrome.exe"],
    "edge": ["Microsoft Edge", "msedge.exe"],
    "vscode": ["Visual Studio Code", "Code.exe"],
    "notepad": ["Notepad", "notepad.exe"],
    "calculator": ["Calculator", "Calculator.exe"],
    "file_explorer": ["File Explorer", "explorer.exe"],
    "spotify": ["Spotify", "Spotify.exe"],
}
RESTRICTED_FILE_DIRS = [str(Path.home() / "Documents"), str(Path.home() / "Desktop")]

# ── Security ──
PERMISSION_MODE = os.getenv("DANER_PERMISSION_MODE", "enforce")  # enforce, audit
AUDIT_DB_PATH = DATA_DIR / "daner_security_audit.db"
ENABLE_RATE_LIMITING = os.getenv("DANER_RATE_LIMIT", "true").lower() in {"1", "true", "yes"}
MAX_REQUESTS_PER_MINUTE = int(os.getenv("DANER_RATE_LIMIT_RPM", "60"))

# ── OMNITRIX integration ──
OMNITRIX_API_URL = os.getenv("OMNITRIX_API_URL", "http://localhost:3000")
OMNITRIX_WS_URL = os.getenv("OMNITRIX_WS_URL", "ws://localhost:3000")
DANER_API_PORT = int(os.getenv("DANER_API_PORT", "8741"))
DANER_API_HOST = os.getenv("DANER_API_HOST", "127.0.0.1")

# ── Gmail ──
GMAIL_CREDENTIALS_PATH = os.getenv("GMAIL_CREDENTIALS_PATH", str(DATA_DIR / "gmail_credentials.json"))
GMAIL_TOKEN_PATH = os.getenv("GMAIL_TOKEN_PATH", str(DATA_DIR / "gmail_token.json"))
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "")
GMAIL_ADDRESS = os.getenv("GMAIL_ADDRESS", "")
GMAIL_APP_PASSWORD = os.getenv("GMAIL_APP_PASSWORD", "")
GMAIL_SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/gmail.compose",
    "https://www.googleapis.com/auth/gmail.modify",
    "https://www.googleapis.com/auth/calendar",
]

# ── Memory ──
MEMORY_ENABLED = os.getenv("DANER_MEMORY", "true").lower() in {"1", "true", "yes"}
MEMORY_DB_PATH = DATA_DIR / "daner_memory.db"
CONTEXT_RECENT_MESSAGES = int(os.getenv("DANER_CONTEXT_RECENT", "12"))
MAX_CONTEXT_MESSAGES = int(os.getenv("DANER_MAX_CONTEXT", "50"))


def provider_api_key() -> str:
    """Return the API key for the configured provider."""
    keys = {
        "gemini": GEMINI_API_KEY,
        "openai": OPENAI_API_KEY,
        "anthropic": ANTHROPIC_API_KEY,
        "ollama": "",
    }
    return keys.get(LLM_PROVIDER, "")


def is_provider_configured() -> bool:
    """Check if the configured LLM provider has credentials or is local."""
    if LLM_PROVIDER == "ollama":
        return True  # Ollama may or may not be running; health check decides
    return bool(provider_api_key())
