"""Transcript persistence helpers keeping delivered vs interrupted text accurate."""
from __future__ import annotations

from typing import Any
from call_receiver.database import CallReceiverDatabase


class TranscriptManager:
    def __init__(self, db: CallReceiverDatabase) -> None:
        self.db = db

    def record_caller_turn(self, *, call_id: str, user_id: str, text: str, language: str = "en") -> dict[str, Any]:
        return self.db.add_turn(
            call_id=call_id,
            user_id=user_id,
            speaker="caller",
            text=text,
            delivered=True,
            interrupted=False,
            language=language,
        )

    def record_ai_turn(
        self,
        *,
        call_id: str,
        user_id: str,
        text: str,
        delivered: bool = True,
        interrupted: bool = False,
        language: str = "en",
    ) -> dict[str, Any]:
        return self.db.add_turn(
            call_id=call_id,
            user_id=user_id,
            speaker="ai",
            text=text,
            delivered=delivered,
            interrupted=interrupted,
            language=language,
        )
