"""Per-tenant owner-approved shareable knowledge base."""
from __future__ import annotations

from typing import Any
from call_receiver.database import CallReceiverDatabase


class KnowledgeStore:
    def __init__(self, db: CallReceiverDatabase) -> None:
        self.db = db

    def retrieve_shareable(self, user_id: str, query: str, limit: int = 5) -> list[dict[str, Any]]:
        items = self.db.list_knowledge(user_id, shareable_only=True)
        if not items:
            return []
        tokens = {w for w in (query or "").lower().split() if len(w) > 2}
        if not tokens:
            return items[:limit]
        scored: list[tuple[int, dict[str, Any]]] = []
        for it in items:
            hay = f"{it['title']} {it['content']} {it['category']}".lower()
            score = sum(1 for t in tokens if t in hay)
            scored.append((score, it))
        scored.sort(key=lambda x: x[0], reverse=True)
        return [it for score, it in scored[:limit] if score > 0] or items[:2]
