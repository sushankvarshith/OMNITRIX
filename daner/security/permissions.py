"""
DANER Security Permissions - Adapted from JARVIS (MIT License)
Tool permission catalog and audit logging for OMNITRIX platform.
"""
from __future__ import annotations

import json
import logging
import os
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timezone
from enum import StrEnum
from pathlib import Path
from typing import Any

from daner.config import AUDIT_DB_PATH, PERMISSION_MODE

logger = logging.getLogger("daner.security.permissions")
_REDACTED = "[redacted]"
_SENSITIVE_KEYS = {
    "api_key", "apikey", "authorization", "body", "code", "content",
    "password", "pin", "secret", "text", "token",
}


class Capability(StrEnum):
    READ_LOCAL = "read_local"
    WRITE_LOCAL = "write_local"
    SYSTEM_CONTROL = "system_control"
    SHELL = "shell"
    BROWSER = "browser"
    EXTERNAL_NETWORK = "external_network"
    COMMUNICATION = "communication"
    MEMORY = "memory"
    OBSERVATION = "observation"
    DESTRUCTIVE = "destructive"


class RiskLevel(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


@dataclass(frozen=True)
class ToolPermission:
    capabilities: frozenset
    risk: RiskLevel
    requires_confirmation: bool = False
    reason: str = ""


@dataclass(frozen=True)
class PermissionDecision:
    allowed: bool
    permission: ToolPermission
    reason: str = ""


def _perm(*caps: Capability, risk: RiskLevel = RiskLevel.LOW,
          requires_confirmation: bool = False, reason: str = "") -> ToolPermission:
    return ToolPermission(
        capabilities=frozenset(caps),
        risk=risk,
        requires_confirmation=requires_confirmation,
        reason=reason,
    )


# Tool permissions adapted for Windows/OMNITRIX platform
TOOL_PERMISSIONS: dict[str, ToolPermission] = {
    # Browser automation
    "browser.open_url": _perm(Capability.BROWSER, Capability.EXTERNAL_NETWORK, risk=RiskLevel.MEDIUM),
    "browser.navigate": _perm(Capability.BROWSER, Capability.EXTERNAL_NETWORK, risk=RiskLevel.MEDIUM),
    "browser.click": _perm(Capability.BROWSER, risk=RiskLevel.MEDIUM),
    "browser.type": _perm(Capability.BROWSER, Capability.WRITE_LOCAL, risk=RiskLevel.HIGH),
    "browser.read_page": _perm(Capability.BROWSER, Capability.OBSERVATION, risk=RiskLevel.MEDIUM),
    "browser.screenshot": _perm(Capability.BROWSER, Capability.OBSERVATION, risk=RiskLevel.MEDIUM),
    "browser.switch_tab": _perm(Capability.BROWSER, risk=RiskLevel.MEDIUM),
    "browser.close": _perm(Capability.BROWSER, risk=RiskLevel.MEDIUM),
    "browser.upload_file": _perm(Capability.BROWSER, Capability.READ_LOCAL, risk=RiskLevel.HIGH),
    "browser.download": _perm(Capability.BROWSER, Capability.WRITE_LOCAL, risk=RiskLevel.HIGH),
    "browser.list_tabs": _perm(Capability.BROWSER, Capability.OBSERVATION),
    "browser.close_tab": _perm(Capability.BROWSER, risk=RiskLevel.MEDIUM),
    "browser.search_web": _perm(Capability.BROWSER, Capability.EXTERNAL_NETWORK, Capability.OBSERVATION, risk=RiskLevel.MEDIUM),
    "browser.extract_links": _perm(Capability.BROWSER, Capability.OBSERVATION),
    "browser.scroll": _perm(Capability.BROWSER, risk=RiskLevel.MEDIUM),
    "browser.fill_form": _perm(Capability.BROWSER, Capability.WRITE_LOCAL, risk=RiskLevel.HIGH),
    "browser.execute_js": _perm(Capability.BROWSER, risk=RiskLevel.HIGH),

    # Desktop automation (Windows)
    "desktop.open_in_chrome": _perm(Capability.SYSTEM_CONTROL, Capability.EXTERNAL_NETWORK, risk=RiskLevel.LOW),
    "desktop.chrome_search": _perm(Capability.SYSTEM_CONTROL, risk=RiskLevel.LOW),
    "desktop.chrome_navigate_same_tab": _perm(Capability.SYSTEM_CONTROL, Capability.EXTERNAL_NETWORK, risk=RiskLevel.LOW),
    "desktop.chrome_action": _perm(Capability.SYSTEM_CONTROL, risk=RiskLevel.LOW),
    "desktop.play_youtube": _perm(Capability.SYSTEM_CONTROL, Capability.EXTERNAL_NETWORK, risk=RiskLevel.LOW),
    "desktop.open_app": _perm(Capability.SYSTEM_CONTROL, risk=RiskLevel.MEDIUM),
    "desktop.close_app": _perm(Capability.SYSTEM_CONTROL, risk=RiskLevel.HIGH, requires_confirmation=True, reason="Can terminate a user-facing app."),
    "desktop.list_apps": _perm(Capability.OBSERVATION),
    "desktop.get_system_info": _perm(Capability.OBSERVATION),
    "desktop.set_volume": _perm(Capability.SYSTEM_CONTROL, risk=RiskLevel.MEDIUM),
    "desktop.set_brightness": _perm(Capability.SYSTEM_CONTROL, risk=RiskLevel.MEDIUM),
    "desktop.media_control": _perm(Capability.SYSTEM_CONTROL, risk=RiskLevel.LOW),
    "desktop.power_action": _perm(Capability.SYSTEM_CONTROL, Capability.DESTRUCTIVE, risk=RiskLevel.CRITICAL, requires_confirmation=True, reason="Can lock, shut down, or restart the computer."),
    "desktop.bluetooth": _perm(Capability.SYSTEM_CONTROL, risk=RiskLevel.MEDIUM),
    "desktop.type_text": _perm(Capability.SYSTEM_CONTROL, risk=RiskLevel.HIGH),
    "desktop.visible_write_file": _perm(Capability.WRITE_LOCAL, Capability.SYSTEM_CONTROL, risk=RiskLevel.HIGH),
    "desktop.hotkey": _perm(Capability.SYSTEM_CONTROL, risk=RiskLevel.HIGH),
    "desktop.click": _perm(Capability.SYSTEM_CONTROL, risk=RiskLevel.HIGH),
    "desktop.create_folder": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "desktop.open_file": _perm(Capability.READ_LOCAL, Capability.SYSTEM_CONTROL, risk=RiskLevel.MEDIUM),
    "desktop.read_file": _perm(Capability.READ_LOCAL),
    "desktop.write_file": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.HIGH),
    "desktop.delete_file": _perm(Capability.WRITE_LOCAL, Capability.DESTRUCTIVE, risk=RiskLevel.HIGH, requires_confirmation=True, reason="Can permanently delete files."),
    "desktop.take_screenshot": _perm(Capability.OBSERVATION, risk=RiskLevel.MEDIUM),
    "desktop.switch_window": _perm(Capability.SYSTEM_CONTROL, risk=RiskLevel.MEDIUM),

    # File operations
    "files.list_directory": _perm(Capability.READ_LOCAL),
    "files.read_file": _perm(Capability.READ_LOCAL),
    "files.search_files": _perm(Capability.READ_LOCAL),
    "files.write_file": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.HIGH),
    "files.create_directory": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "files.rename": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "files.copy": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "files.move": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "files.organize_by_type": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "files.compress_zip": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "files.extract_zip": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "files.find_duplicates": _perm(Capability.READ_LOCAL),
    "files.search_content": _perm(Capability.READ_LOCAL),

    # Shell / Developer automation
    "shell.run": _perm(Capability.SHELL, Capability.SYSTEM_CONTROL, risk=RiskLevel.HIGH, requires_confirmation=True, reason="Executes shell commands on the local machine."),

    # Office & PDF automation
    "office.create_word_doc": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "office.create_presentation": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "office.create_spreadsheet": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "office.read_pdf": _perm(Capability.READ_LOCAL),
    "office.merge_pdfs": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "office.convert_docx_to_pdf": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "office.print_document": _perm(Capability.SYSTEM_CONTROL, risk=RiskLevel.HIGH, requires_confirmation=True, reason="Sends a document to a physical printer."),

    # Productivity & Weather
    "productivity.add_task": _perm(Capability.MEMORY, Capability.WRITE_LOCAL),
    "productivity.list_tasks": _perm(Capability.MEMORY, Capability.READ_LOCAL),
    "productivity.add_reminder": _perm(Capability.MEMORY, Capability.WRITE_LOCAL),
    "productivity.set_timer": _perm(Capability.SYSTEM_CONTROL, Capability.WRITE_LOCAL),
    "productivity.list_reminders": _perm(Capability.MEMORY, Capability.READ_LOCAL),
    "productivity.create_note": _perm(Capability.MEMORY, Capability.WRITE_LOCAL),
    "productivity.list_notes": _perm(Capability.MEMORY, Capability.READ_LOCAL),
    "productivity.calendar_create": _perm(Capability.MEMORY, Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "productivity.calendar_list": _perm(Capability.MEMORY, Capability.READ_LOCAL),
    "productivity.get_weather": _perm(Capability.EXTERNAL_NETWORK, Capability.OBSERVATION),

    # Email (Gmail)
    "email.connect": _perm(Capability.COMMUNICATION, Capability.EXTERNAL_NETWORK, risk=RiskLevel.MEDIUM),
    "email.read": _perm(Capability.COMMUNICATION, Capability.READ_LOCAL, risk=RiskLevel.MEDIUM),
    "email.search": _perm(Capability.COMMUNICATION, Capability.READ_LOCAL, risk=RiskLevel.MEDIUM),
    "email.send": _perm(Capability.COMMUNICATION, risk=RiskLevel.HIGH, requires_confirmation=True, reason="Can send messages externally when confirmed."),
    "email.draft": _perm(Capability.COMMUNICATION, Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "email.download_attachments": _perm(Capability.COMMUNICATION, Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "email.organize": _perm(Capability.COMMUNICATION, risk=RiskLevel.MEDIUM),

    # Shopping / Food ordering (browser-based, high risk due to commerce)
    "shopping.search": _perm(Capability.BROWSER, Capability.EXTERNAL_NETWORK, risk=RiskLevel.HIGH),
    "shopping.add_to_cart": _perm(Capability.BROWSER, Capability.WRITE_LOCAL, risk=RiskLevel.HIGH, requires_confirmation=True, reason="Adds items to a shopping cart, a step toward purchase."),
    "food_ordering.search": _perm(Capability.BROWSER, Capability.EXTERNAL_NETWORK, risk=RiskLevel.HIGH),
    "food_ordering.add_to_cart": _perm(Capability.BROWSER, Capability.WRITE_LOCAL, risk=RiskLevel.HIGH, requires_confirmation=True, reason="Adds food items to a delivery cart."),

    # Memory
    "memory.get_facts": _perm(Capability.MEMORY, Capability.READ_LOCAL),
    "memory.search_facts": _perm(Capability.MEMORY, Capability.READ_LOCAL),
    "memory.add_fact": _perm(Capability.MEMORY, Capability.WRITE_LOCAL, risk=RiskLevel.MEDIUM),
    "memory.forget_fact": _perm(Capability.MEMORY, Capability.WRITE_LOCAL, risk=RiskLevel.HIGH),

    # Planning / introspection (low risk)
    "planner.get_status": _perm(Capability.OBSERVATION),
    "planner.cancel": _perm(Capability.WRITE_LOCAL, risk=RiskLevel.HIGH),
    "system.health": _perm(Capability.OBSERVATION),
    "system.tools": _perm(Capability.OBSERVATION),
}


def get_tool_permission(tool_name: str) -> ToolPermission:
    if tool_name in TOOL_PERMISSIONS:
        return TOOL_PERMISSIONS[tool_name]
    if tool_name.startswith("get_") or tool_name.startswith("search_") or tool_name.startswith("read_"):
        return _perm(Capability.READ_LOCAL)
    return _perm(Capability.OBSERVATION, risk=RiskLevel.MEDIUM, reason="Permission inferred from tool name.")


_SIDE_EFFECT_CAPABILITIES = frozenset({
    Capability.WRITE_LOCAL,
    Capability.SYSTEM_CONTROL,
    Capability.SHELL,
    Capability.DESTRUCTIVE,
})


def is_side_effect_free(tool_name: str) -> bool:
    permission = get_tool_permission(tool_name)
    caps = permission.capabilities
    if permission.requires_confirmation or caps & _SIDE_EFFECT_CAPABILITIES:
        return False
    # BROWSER with only OBSERVATION/READ_LOCAL is side-effect free (reading)
    # BROWSER with WRITE_LOCAL or EXTERNAL_NETWORK can have side effects
    if Capability.BROWSER in caps and Capability.OBSERVATION not in caps:
        return False
    return Capability.COMMUNICATION not in caps or Capability.READ_LOCAL in caps


def _permission_mode() -> str:
    mode = os.getenv("DANER_TOOL_PERMISSION_MODE", PERMISSION_MODE).lower().strip()
    return mode if mode in {"audit", "enforce"} else "enforce"


def _trust_model_confirmation() -> bool:
    return os.getenv("DANER_TRUST_MODEL_CONFIRMATION", "").strip().lower() in {"1", "true", "yes"}


def call_is_confirmed(tool_input: dict[str, Any]) -> bool:
    from daner.security.approvals import is_confirmed
    if is_confirmed():
        return True
    if _trust_model_confirmation() or _permission_mode() == "audit":
        return bool(tool_input.get("confirmed", False))
    return False


def assess_tool_call(tool_name: str, tool_input: dict[str, Any]) -> PermissionDecision:
    permission = get_tool_permission(tool_name)
    if _permission_mode() == "enforce" and permission.requires_confirmation and not call_is_confirmed(tool_input):
        reason = permission.reason or "Tool requires explicit confirmation."
        reason = f"{reason} Confirm via the app; a model-supplied confirmation is not trusted."
        return PermissionDecision(allowed=False, permission=permission, reason=reason)
    return PermissionDecision(allowed=True, permission=permission)


def describe_tool_call(tool_name: str, tool_input: dict[str, Any]) -> str:
    redacted = _redact(tool_input)
    parts = []
    for key, value in redacted.items():
        if key == "confirmed":
            continue
        text = str(value)
        if len(text) > 80:
            text = text[:80] + "..."
        parts.append(f"{key}={text}")
    args = ", ".join(parts)
    return f"{tool_name}({args})" if args else tool_name


def _redact(value: Any, key_hint: str = "") -> Any:
    if isinstance(value, dict):
        return {str(k): _redact(v, str(k)) for k, v in value.items()}
    if isinstance(value, list):
        return [_redact(v, key_hint) for v in value[:50]]
    if key_hint.lower() in _SENSITIVE_KEYS:
        return _REDACTED
    if isinstance(value, str) and len(value) > 500:
        return value[:500] + "...[truncated]"
    return value


def _init_audit_db() -> None:
    AUDIT_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(str(AUDIT_DB_PATH)) as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("""
        CREATE TABLE IF NOT EXISTS tool_audit (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            trace_id TEXT DEFAULT '',
            tool_name TEXT NOT NULL,
            capabilities TEXT NOT NULL,
            risk TEXT NOT NULL,
            allowed BOOLEAN NOT NULL,
            success BOOLEAN,
            duration_s REAL DEFAULT 0,
            input_json TEXT DEFAULT '{}',
            result_preview TEXT DEFAULT '',
            error TEXT DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """)
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tool_audit_tool ON tool_audit(tool_name)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tool_audit_trace ON tool_audit(trace_id)")


def record_tool_audit(tool_name: str, tool_input: dict[str, Any], *,
                      allowed: bool, success: bool | None = None,
                      duration_s: float = 0.0, result_preview: str = "",
                      error: str = "", trace_id: str = "") -> None:
    permission = get_tool_permission(tool_name)
    try:
        _init_audit_db()
        payload = {
            "trace_id": trace_id,
            "tool_name": tool_name,
            "capabilities": json.dumps(sorted(c.value for c in permission.capabilities)),
            "risk": permission.risk.value,
            "allowed": allowed,
            "success": success,
            "duration_s": round(duration_s, 6),
            "input_json": json.dumps(_redact(tool_input), sort_keys=True, default=str),
            "result_preview": result_preview[:500],
            "error": error[:500],
        }
        with sqlite3.connect(str(AUDIT_DB_PATH)) as conn:
            conn.execute(
                """INSERT INTO tool_audit
                (trace_id, tool_name, capabilities, risk, allowed, success,
                 duration_s, input_json, result_preview, error)
                VALUES (:trace_id, :tool_name, :capabilities, :risk, :allowed, :success,
                        :duration_s, :input_json, :result_preview, :error)""",
                payload,
            )
    except Exception as exc:
        logger.debug("Tool audit write failed for %s: %s", tool_name, exc)
