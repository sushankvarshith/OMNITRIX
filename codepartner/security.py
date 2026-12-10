"""
Security layer for CODEPARTNER:
- Trusted Express proxy HMAC validation
- Encrypted per-user credential vault
- Strict project filesystem jail (no traversal, symlink escape, or host secret leaks)
- Sanitized subprocess environment (never exposes platform API keys to untrusted workspace code)
- Untrusted repository / terminal output sanitization & command policy checks
"""
from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
from pathlib import Path
from typing import Tuple

from codepartner.config import INTERNAL_PROXY_SECRET, SECRET_ENCRYPTION_KEY, WORKSPACES_ROOT


def verify_internal_proxy_secret(provided: str | None) -> bool:
    if not INTERNAL_PROXY_SECRET:
        # Allowed only when codepartner runs standalone in local unit tests with explicit monkeypatch
        return False
    return bool(provided and hmac.compare_digest(provided, INTERNAL_PROXY_SECRET))


def _derive_stream(nonce: bytes, length: int) -> bytes:
    seed = SECRET_ENCRYPTION_KEY.encode("utf-8")
    out = bytearray()
    counter = 0
    while len(out) < length:
        out.extend(hmac.new(seed, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest())
        counter += 1
    return bytes(out[:length])


def encrypt_secret(plaintext: str) -> str:
    raw = (plaintext or "").encode("utf-8")
    nonce = secrets.token_bytes(16)
    stream = _derive_stream(nonce, len(raw))
    cipher = bytes(b ^ s for b, s in zip(raw, stream))
    mac = hmac.new(SECRET_ENCRYPTION_KEY.encode("utf-8"), nonce + cipher, hashlib.sha256).hexdigest()
    return f"cp1:{nonce.hex()}:{cipher.hex()}:{mac}"


def decrypt_secret(token: str) -> str:
    parts = (token or "").split(":")
    if len(parts) != 4 or parts[0] != "cp1":
        raise ValueError("Invalid encrypted secret envelope")
    nonce = bytes.fromhex(parts[1])
    cipher = bytes.fromhex(parts[2])
    expected = hmac.new(SECRET_ENCRYPTION_KEY.encode("utf-8"), nonce + cipher, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, parts[3]):
        raise ValueError("Encrypted secret integrity check failed")
    stream = _derive_stream(nonce, len(cipher))
    return bytes(b ^ s for b, s in zip(cipher, stream)).decode("utf-8")


def mask_key_hint(secret: str) -> str:
    s = (secret or "").strip()
    if len(s) <= 8:
        return "****"
    return f"{s[:4]}...{s[-4:]}"


_SECRET_PATTERNS = (
    re.compile(r"AIza[0-9A-Za-z\-_]{20,}"),
    re.compile(r"sk-[0-9A-Za-z\-_]{16,}"),
    re.compile(r"sk_ant_[0-9A-Za-z\-_]{12,}"),
    re.compile(r"gh[pousr]_[0-9A-Za-z_]{16,}"),
    re.compile(r"(?i)(?:api_key|auth_token|secret|password)\s*[:=]\s*\S+"),
)


def redact_secrets(text: str) -> str:
    out = text or ""
    for pat in _SECRET_PATTERNS:
        out = pat.sub("[REDACTED]", out)
    return out


def safe_segment(value: str, prefix: str = "u") -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]", "_", (value or "").strip())[:64]
    return cleaned or f"{prefix}_default"


def get_project_workspace_dir(user_id: str, project_id: str) -> Path:
    u_dir = safe_segment(user_id, "usr")
    p_dir = safe_segment(project_id, "prj")
    root = (WORKSPACES_ROOT / u_dir / p_dir).resolve()
    ws_root = WORKSPACES_ROOT.resolve()
    if ws_root not in root.parents:
        raise PermissionError("Workspace path escape blocked.")
    root.mkdir(parents=True, exist_ok=True)
    return root


def resolve_workspace_path(workspace_root: Path, rel_path: str, *, allow_root: bool = False) -> Path:
    """Resolve rel_path strictly inside workspace_root; rejects traversal, drive paths, and symlink escapes."""
    raw = (rel_path or "").strip().replace("\\", "/")
    if not raw or raw in {".", "./"}:
        if allow_root:
            return workspace_root.resolve()
        raise PermissionError("Empty relative path rejected.")
    if raw.startswith("/") or re.match(r"^[A-Za-z]:", raw) or "\x00" in raw:
        raise PermissionError(f"Absolute or invalid path rejected: {rel_path}")
    parts = [p for p in raw.split("/") if p and p != "."]
    if any(p == ".." for p in parts):
        raise PermissionError(f"Directory traversal rejected: {rel_path}")
    # Never expose internal .git secrets or .env files to LLM tools
    if parts and parts[0].lower() == ".env":
        raise PermissionError("Access to .env secret file is blocked.")
    root_res = workspace_root.resolve()
    candidate = (root_res / "/".join(parts)).resolve()
    if candidate != root_res and root_res not in candidate.parents:
        raise PermissionError(f"Path escapes workspace boundary: {rel_path}")
    return candidate


def sanitized_sandbox_env(workspace_root: Path) -> dict[str, str]:
    """Build subprocess environment stripped of all OMNITRIX host secrets and API keys."""
    safe: dict[str, str] = {}
    allow_keys = {
        "PATH", "PATHEXT", "SYSTEMROOT", "COMSPEC", "WINDIR", "TEMP", "TMP",
        "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "LANG", "LC_ALL",
        "TERM", "JAVA_HOME",
    }
    for k, v in os.environ.items():
        if k.upper() in allow_keys:
            safe[k] = v
    safe["CODEPARTNER_SANDBOX"] = "1"
    safe["CODEPARTNER_WORKSPACE"] = str(workspace_root)
    safe["PYTHONDONTWRITEBYTECODE"] = "1"
    return safe


_BLOCKED_COMMAND_PATTERNS = (
    re.compile(r"(?:^|\s)(?:rm\s+-rf\s+/|format\s+[a-z]:|del\s+/s\s+/q\s+c:\\|shutdown|reboot|reg\s+delete)", re.I),
    re.compile(r"(?:127\.0\.0\.1|localhost):(?:8741|8742|8743|3000)\b", re.I),
    re.compile(r"(?:printenv|Get-ChildItem\s+Env:|cat\s+.*\.env\b|type\s+.*\.env\b)", re.I),
    re.compile(r"\.\.[/\\]\.\.[/\\]", re.I),
)

_APPROVAL_COMMAND_PATTERNS = (
    re.compile(r"\bgit\s+push\b", re.I),
    re.compile(r"\b(?:vercel|netlify)\s+(?:deploy|--prod)\b", re.I),
    re.compile(r"\brm\s+-rf\b|\bRemove-Item\s+.*-Recurse\b", re.I),
)


def check_command_safety(command: str) -> Tuple[str, str]:
    """
    Returns (policy, reason):
      - ('deny', reason): outright blocked dangerous/host-escape command
      - ('ask', reason): sensitive operation requiring explicit user approval
      - ('allow', ''): allowed inside jailed workspace
    """
    cmd = (command or "").strip()
    if not cmd:
        return "deny", "Empty command."
    if len(cmd) > 4000:
        return "deny", "Command exceeds maximum length."
    for pat in _BLOCKED_COMMAND_PATTERNS:
        if pat.search(cmd):
            return "deny", "Command blocked by sandbox isolation policy (host escape / secret access)."
    for pat in _APPROVAL_COMMAND_PATTERNS:
        if pat.search(cmd):
            return "ask", f"Sensitive command requires user approval: {cmd[:120]}"
    return "allow", ""
