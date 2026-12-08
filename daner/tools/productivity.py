"""
DANER Personal Productivity, Memory, Weather & System Tools
Backed by SQLite (plus Google Calendar API when OAuth2 is configured).
"""
import asyncio
import logging
import sqlite3
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from daner.config import DATA_DIR, MEMORY_ENABLED
from daner.memory.storage import MemoryStore

logger = logging.getLogger("daner.tools.productivity")

PRODUCTIVITY_DB_PATH = DATA_DIR / "daner_productivity.db"
_memory_store = MemoryStore() if MEMORY_ENABLED else None


def _get_conn() -> sqlite3.Connection:
    PRODUCTIVITY_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(PRODUCTIVITY_DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("""
        CREATE TABLE IF NOT EXISTS tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            due_date TEXT DEFAULT '',
            status TEXT DEFAULT 'pending',
            created_at TEXT NOT NULL
        )
    """)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS reminders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            remind_at TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
    """)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS notes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
    """)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            summary TEXT NOT NULL,
            start_iso TEXT NOT NULL,
            end_iso TEXT NOT NULL,
            description TEXT DEFAULT '',
            created_at TEXT NOT NULL
        )
    """)
    return conn


# ── Memory tools ──
def memory_get_facts(**kwargs) -> dict:
    if not _memory_store:
        return {"facts": [], "error": "Memory disabled."}
    return {"facts": _memory_store.get_facts("default")}


def memory_search_facts(query: str, category: str | None = None, **kwargs) -> dict:
    if not _memory_store:
        return {"facts": [], "error": "Memory disabled."}
    return {"facts": _memory_store.search_facts("default", query, category=category)}


def memory_add_fact(category: str, subject: str, value: str, **kwargs) -> dict:
    if not _memory_store:
        return {"success": False, "error": "Memory disabled."}
    _memory_store.add_fact("default", category, subject, value)
    return {"success": True}


def memory_forget_fact(subject: str, **kwargs) -> dict:
    if not _memory_store:
        return {"success": False, "error": "Memory disabled."}
    return {"success": _memory_store.delete_fact("default", subject)}


# ── Productivity tools ──
def productivity_add_task(title: str, due_date: str = "", **kwargs) -> dict:
    with _get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO tasks (title, due_date, created_at) VALUES (?, ?, ?)",
            (title, due_date, datetime.now(timezone.utc).isoformat()),
        )
        return {"success": True, "id": cur.lastrowid, "title": title, "due_date": due_date}


def productivity_list_tasks(status: str = "pending", **kwargs) -> dict:
    with _get_conn() as conn:
        rows = conn.execute(
            "SELECT id, title, due_date, status FROM tasks WHERE status=? ORDER BY id DESC",
            (status,),
        ).fetchall()
    return {"tasks": [dict(r) for r in rows]}


def productivity_add_reminder(title: str, remind_at: str, **kwargs) -> dict:
    with _get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO reminders (title, remind_at, created_at) VALUES (?, ?, ?)",
            (title, remind_at, datetime.now(timezone.utc).isoformat()),
        )
        return {"success": True, "id": cur.lastrowid, "title": title, "remind_at": remind_at}


async def _fire_alarm_after(seconds: int, label: str) -> None:
    await asyncio.sleep(max(1, seconds))
    try:
        import winsound
        for _ in range(3):
            winsound.Beep(880, 250)
            await asyncio.sleep(0.1)
    except Exception:
        pass
    try:
        safe = label.replace("'", "")
        ps = (
            "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null;"
            "$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent(0);"
            f"$xml.GetElementsByTagName('text').Item(0).AppendChild($xml.CreateTextNode('DANER Alarm: {safe}')) | Out-Null;"
            "$toast = [Windows.UI.Notifications.ToastNotification]::new($xml);"
            "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('OMNITRIX DANER').Show($toast);"
        )
        subprocess.Popen(["powershell", "-NoProfile", "-Command", ps])
    except Exception:
        pass


async def productivity_set_timer(seconds: int, label: str = "DANER Timer", **kwargs) -> dict:
    """Set a live countdown timer/alarm that beeps and shows a Windows toast when complete."""
    secs = max(1, min(86400, int(seconds)))
    asyncio.create_task(_fire_alarm_after(secs, label))
    with _get_conn() as conn:
        conn.execute(
            "INSERT INTO reminders (title, remind_at, created_at) VALUES (?, ?, ?)",
            (label, f"in {secs}s", datetime.now(timezone.utc).isoformat()),
        )
    return {"success": True, "seconds": secs, "label": label}


def productivity_list_reminders(**kwargs) -> dict:
    with _get_conn() as conn:
        rows = conn.execute("SELECT id, title, remind_at FROM reminders ORDER BY id DESC").fetchall()
    return {"reminders": [dict(r) for r in rows]}


def productivity_create_note(title: str, content: str, **kwargs) -> dict:
    with _get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO notes (title, content, created_at) VALUES (?, ?, ?)",
            (title, content, datetime.now(timezone.utc).isoformat()),
        )
        return {"success": True, "id": cur.lastrowid, "title": title}


def productivity_list_notes(**kwargs) -> dict:
    with _get_conn() as conn:
        rows = conn.execute("SELECT id, title, content, created_at FROM notes ORDER BY id DESC LIMIT 50").fetchall()
    return {"notes": [dict(r) for r in rows]}


def productivity_calendar_create(summary: str, start_iso: str, end_iso: str,
                                 description: str = "", **kwargs) -> dict:
    with _get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO events (summary, start_iso, end_iso, description, created_at) VALUES (?, ?, ?, ?, ?)",
            (summary, start_iso, end_iso, description, datetime.now(timezone.utc).isoformat()),
        )
        return {"success": True, "id": cur.lastrowid, "summary": summary, "start_iso": start_iso}


def productivity_calendar_list(**kwargs) -> dict:
    with _get_conn() as conn:
        rows = conn.execute("SELECT id, summary, start_iso, end_iso, description FROM events ORDER BY start_iso ASC").fetchall()
    return {"events": [dict(r) for r in rows]}


async def productivity_get_weather(city: str = "Nellore", **kwargs) -> dict:
    """Fetch current weather for a city using wttr.in."""
    try:
        import httpx
        from urllib.parse import quote
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(f"https://wttr.in/{quote(city)}?format=j1")
            resp.raise_for_status()
            data = resp.json()
            current = (data.get("current_condition") or [{}])[0]
            return {
                "success": True,
                "city": city,
                "temp_c": current.get("temp_C"),
                "feels_like_c": current.get("FeelsLikeC"),
                "condition": ((current.get("weatherDesc") or [{}])[0]).get("value", ""),
                "humidity": current.get("humidity"),
            }
    except Exception as e:
        return {"success": False, "city": city, "error": str(e)}


def system_health(**kwargs) -> dict:
    from daner.config import LLM_PROVIDER, is_provider_configured, PERMISSION_MODE
    from daner.tools.registry import list_all_tools
    return {
        "status": "ok",
        "provider": LLM_PROVIDER,
        "provider_configured": is_provider_configured(),
        "permission_mode": PERMISSION_MODE,
        "tools_count": len(list_all_tools()),
    }


def system_tools(**kwargs) -> dict:
    from daner.tools.registry import list_all_tools
    return {"tools": list_all_tools()}


PRODUCTIVITY_TOOLS = {
    "memory.get_facts": memory_get_facts,
    "memory.search_facts": memory_search_facts,
    "memory.add_fact": memory_add_fact,
    "memory.forget_fact": memory_forget_fact,
    "productivity.add_task": productivity_add_task,
    "productivity.list_tasks": productivity_list_tasks,
    "productivity.add_reminder": productivity_add_reminder,
    "productivity.set_timer": productivity_set_timer,
    "productivity.list_reminders": productivity_list_reminders,
    "productivity.create_note": productivity_create_note,
    "productivity.list_notes": productivity_list_notes,
    "productivity.calendar_create": productivity_calendar_create,
    "productivity.calendar_list": productivity_calendar_list,
    "productivity.get_weather": productivity_get_weather,
    "system.health": system_health,
    "system.tools": system_tools,
}
