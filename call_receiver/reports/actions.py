"""Action-item extraction strictly grounded in explicit turn IDs."""
from __future__ import annotations

from typing import Any
from call_receiver.memory.session import CallSessionMemory


def extract_grounded_action_items(session: CallSessionMemory, turns: list[dict[str, Any]]) -> list[dict[str, Any]]:
    caller_turn_ids = [t["turn_id"] for t in turns if t["speaker"] == "caller"]
    evidence = caller_turn_ids[-2:] if caller_turn_ids else []
    actions: list[dict[str, Any]] = []
    slots = session.confirmed_slots

    if "meeting_reschedule" in session.intents or "appointment" in session.intents:
        dt = slots.get("date_time")
        venue = slots.get("venue")
        desc = "Note updated schedule"
        if dt and venue:
            desc = f"Attend/confirm meeting on {dt} at {venue}"
        elif dt:
            desc = f"Confirm venue for meeting at {dt}"
        actions.append({"description": desc, "due_at": dt, "evidence_turn_ids": evidence})

    for detail in session.key_details[:3]:
        actions.append({"description": detail, "due_at": slots.get("date_time"), "evidence_turn_ids": evidence})

    if slots.get("callback_requested"):
        cb_time = slots.get("callback_time") or "when available"
        actions.append({
            "description": f"Call back caller ({cb_time})",
            "due_at": slots.get("callback_time"),
            "evidence_turn_ids": evidence,
        })

    if not actions and caller_turn_ids:
        actions.append({
            "description": "Review caller message in transcript",
            "due_at": None,
            "evidence_turn_ids": evidence,
        })
    return actions
