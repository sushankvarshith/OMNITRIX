"""Bounded Call Session Memory tracking confirmed slots, corrections, and rolling summary."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class CallSessionMemory:
    call_id: str
    user_id: str
    timezone: str = "Asia/Kolkata"
    started_at: str = ""
    max_recent_turns: int = 12
    turns: list[dict[str, Any]] = field(default_factory=list)
    confirmed_slots: dict[str, Any] = field(default_factory=dict)
    intents: list[str] = field(default_factory=list)
    key_details: list[str] = field(default_factory=list)
    pending_questions: list[str] = field(default_factory=list)
    answered_questions: set[str] = field(default_factory=set)
    corrections: list[dict[str, Any]] = field(default_factory=list)
    greeted: bool = False
    consent_status: str = "pending"
    language: str = "en"
    category: str = "general"
    priority: str = "medium"
    urgency_reason: str | None = None
    rolling_summary: str = ""

    def append_turn(self, turn: dict[str, Any]) -> None:
        self.turns.append(turn)
        if len(self.turns) > 80:
            # Summarize older turns cleanly so active memory stays bounded
            dropped = self.turns[: len(self.turns) - self.max_recent_turns]
            snippet = " | ".join(f"{t['speaker']}: {t['text'][:80]}" for t in dropped[-4:])
            self.rolling_summary = f"{self.rolling_summary} ; {snippet}".strip(" ;")[-800:]
            self.turns = self.turns[-self.max_recent_turns :]

    def recent_turns(self) -> list[dict[str, Any]]:
        return self.turns[-self.max_recent_turns :]

    def update_slot(self, key: str, value: Any, *, source_turn_id: str | None = None) -> None:
        if value in (None, "", []):
            return
        prev = self.confirmed_slots.get(key)
        if prev and prev != value:
            self.corrections.append({
                "slot": key,
                "previous": prev,
                "updated": value,
                "turn_id": source_turn_id,
            })
        self.confirmed_slots[key] = value
        self.answered_questions.add(key)
        if key in self.pending_questions:
            self.pending_questions.remove(key)

    def add_intent(self, intent: str) -> None:
        if intent and intent not in self.intents:
            self.intents.append(intent)

    def add_key_detail(self, detail: str) -> None:
        clean = detail.strip()
        if clean and clean not in self.key_details:
            self.key_details.append(clean)
