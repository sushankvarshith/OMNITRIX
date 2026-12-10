"""
Per-tenant number resolution, activation modes, call rules, and contact screening.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from zoneinfo import ZoneInfo

from call_receiver.database import CallReceiverDatabase


def _last10_digits(phone: str | None) -> str:
    d = "".join(c for c in (phone or "") if c.isdigit())
    return d[-10:] if len(d) >= 10 else d


def _same_phone_number(a: str | None, b: str | None) -> bool:
    da, db = _last10_digits(a), _last10_digits(b)
    return bool(da and db and da == db)


def _in_schedule_window(tz_name: str, start_hhmm: str, end_hhmm: str, now_dt: datetime | None = None) -> bool:
    try:
        tz = ZoneInfo(tz_name or "Asia/Kolkata")
    except Exception:
        tz = timezone.utc
    cur = (now_dt or datetime.now(timezone.utc)).astimezone(tz)
    cur_mins = cur.hour * 60 + cur.minute
    try:
        sh, sm = (int(x) for x in start_hhmm.split(":", 1))
        eh, em = (int(x) for x in end_hhmm.split(":", 1))
        s_mins = sh * 60 + sm
        e_mins = eh * 60 + em
    except Exception:
        return True
    if s_mins <= e_mins:
        return s_mins <= cur_mins <= e_mins
    return cur_mins >= s_mins or cur_mins <= e_mins


class CallRouter:
    def __init__(self, db: CallReceiverDatabase) -> None:
        self.db = db

    def resolve_and_decide(
        self,
        *,
        to_number: str,
        caller_number: str,
        call_reason: str = "",
        forwarded_from: str = "",
        explicit_user_id: str | None = None,
        now_dt: datetime | None = None,
    ) -> dict[str, Any]:
        """
        Determine tenant owner and whether AI Call Receiver should answer, screen, or decline.
        Never identifies tenant solely from caller_number and prevents call-forwarding loops.
        """
        user_id = explicit_user_id
        route_rec = None
        if not user_id and to_number:
            route_rec = self.db.resolve_route_by_number(to_number)
            if route_rec:
                user_id = route_rec["user_id"]

        if not user_id:
            return {
                "accepted": False,
                "action": "decline",
                "reason": "Dialed number is not configured for any OMNITRIX operator.",
                "user_id": None,
            }

        # Guard against self-looping calls (dialed ExoPhone calling itself)
        if _same_phone_number(caller_number, to_number):
            return {
                "accepted": False,
                "action": "decline",
                "reason": "Forwarding loop prevented: caller and dialed AI number match.",
                "user_id": user_id,
                "loop_prevented": True,
            }

        settings = self.db.get_settings(user_id)
        prov = self.db.get_provisioning(user_id)
        if not settings["enabled"]:
            return {
                "accepted": False,
                "action": "decline",
                "reason": "The AI call assistant is currently deactivated. Please call again later.",
                "user_id": user_id,
                "settings": settings,
                "log_missed_offline": True,
            }

        contact = self.db.get_contact_by_phone(user_id, caller_number)
        if contact and contact.get("trust_level") == "blocked":
            return {
                "accepted": False,
                "action": "decline",
                "reason": "Caller number is on owner's blocked list.",
                "user_id": user_id,
                "settings": settings,
                "contact": contact,
            }

        mode = settings.get("activation_mode", "manual")
        if mode == "dnd":
            if not (contact and contact.get("trust_level") == "trusted"):
                return {
                    "accepted": False,
                    "action": "decline",
                    "reason": "Do Not Disturb mode active; non-trusted caller declined.",
                    "user_id": user_id,
                    "settings": settings,
                }
        elif mode == "scheduled":
            if not _in_schedule_window(
                settings.get("schedule_timezone", "Asia/Kolkata"),
                settings.get("schedule_start", "09:00"),
                settings.get("schedule_end", "21:00"),
                now_dt,
            ):
                return {
                    "accepted": False,
                    "action": "decline",
                    "reason": "Outside scheduled answering hours.",
                    "user_id": user_id,
                    "settings": settings,
                }
        elif mode == "unknown_caller":
            if contact and contact.get("trust_level") == "trusted":
                return {
                    "accepted": False,
                    "action": "decline",
                    "reason": "Unknown-caller-only screening active; trusted contact bypassed.",
                    "user_id": user_id,
                    "settings": settings,
                }
        elif mode in {"busy", "unanswered"}:
            # Conditional forwarding only reaches here when carrier forwarded on busy/no-answer; check header/hint if provided
            pass

        # Evaluate owner custom rules
        rules = [r for r in self.db.list_rules(user_id) if r.get("enabled")]
        priority_override = None
        for rule in rules:
            ctype = rule["condition_type"]
            cval = (rule.get("condition_value") or "").lower()
            matched = False
            if ctype == "number" and cval and cval in (caller_number or "").lower():
                matched = True
            elif ctype == "unknown_caller" and not contact:
                matched = True
            elif ctype == "keyword" and cval and cval in (call_reason or "").lower():
                matched = True
            elif ctype == "always":
                matched = True
            if matched:
                if rule["action"] == "block":
                    return {
                        "accepted": False,
                        "action": "decline",
                        "reason": f"Declined by rule '{rule['name']}'.",
                        "user_id": user_id,
                        "settings": settings,
                    }
                if rule.get("priority_override"):
                    priority_override = rule["priority_override"]
                if rule["action"] == "transfer" and settings.get("allow_transfer") and settings.get("transfer_number"):
                    tx = settings["transfer_number"]
                    # Prevent forwarding loops: never transfer back to the owner's forwarding SIM or the ExoPhone itself
                    loop_risk = any(
                        _same_phone_number(tx, num)
                        for num in (
                            prov.get("mobile_number"),
                            prov.get("provisioned_number"),
                            to_number,
                            forwarded_from,
                            caller_number,
                        )
                    )
                    if not loop_risk:
                        return {
                            "accepted": True,
                            "action": "transfer",
                            "transfer_number": tx,
                            "user_id": user_id,
                            "settings": settings,
                            "contact": contact,
                            "priority_override": priority_override,
                        }

        return {
            "accepted": True,
            "action": "answer",
            "user_id": user_id,
            "settings": settings,
            "contact": contact,
            "priority_override": priority_override,
        }
