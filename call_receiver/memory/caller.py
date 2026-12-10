"""Per-tenant caller contact memory. Caller ID is treated as metadata, never verified identity."""
from __future__ import annotations

from typing import Any
from call_receiver.database import CallReceiverDatabase


class CallerMemoryStore:
    def __init__(self, db: CallReceiverDatabase) -> None:
        self.db = db

    def lookup(self, user_id: str, phone_number: str) -> dict[str, Any] | None:
        return self.db.get_contact_by_phone(user_id, phone_number)

    def remember_caller(
        self,
        *,
        user_id: str,
        phone_number: str,
        name: str = "",
        relationship: str = "unknown",
        preferred_language: str = "en",
        notes: str = "",
    ) -> dict[str, Any] | None:
        clean_num = "".join(c for c in (phone_number or "") if c.isdigit() or c == "+")
        if not clean_num or clean_num == "unknown":
            return None
        existing = self.lookup(user_id, clean_num)
        return self.db.upsert_contact(
            user_id,
            {
                "phone_number": clean_num,
                "name": name or (existing or {}).get("name", ""),
                "relationship": relationship if relationship != "unknown" else (existing or {}).get("relationship", "unknown"),
                "trust_level": (existing or {}).get("trust_level", "standard"),
                "preferred_language": preferred_language or (existing or {}).get("preferred_language", "en"),
                "notes": notes or (existing or {}).get("notes", ""),
            },
        )
