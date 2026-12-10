"""
DANER Working Memory - Short-term execution & conversational follow-up state.
Resolves ordinal/anaphoric follow-ups ("play the second one", "open the first paper")
and remembers recent files, search results, and emails across turns.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any


_ORDINAL_MAP = {
    "first": 1, "1st": 1, "one": 1, "1": 1,
    "second": 2, "2nd": 2, "two": 2, "2": 2,
    "third": 3, "3rd": 3, "three": 3, "3": 3,
    "fourth": 4, "4th": 4, "four": 4, "4": 4,
    "fifth": 5, "5th": 5, "five": 5, "5": 5,
}


@dataclass
class UserWorkingState:
    last_search_query: str = ""
    last_search_site: str = ""
    last_search_results: list[dict[str, str]] = field(default_factory=list)
    last_emails: list[dict[str, str]] = field(default_factory=list)
    last_created_paths: list[str] = field(default_factory=list)
    last_tool_summary: str = ""


class WorkingMemory:
    """Per-user in-process working memory for follow-ups and context."""

    def __init__(self) -> None:
        self._states: dict[str, UserWorkingState] = {}

    def get(self, user_id: str = "default") -> UserWorkingState:
        if user_id not in self._states:
            self._states[user_id] = UserWorkingState()
        return self._states[user_id]

    def set_search_results(
        self,
        items: list[dict[str, str]],
        *,
        query: str = "",
        site: str = "",
        user_id: str = "default",
    ) -> None:
        st = self.get(user_id)
        st.last_search_query = query
        st.last_search_site = site
        st.last_search_results = [
            {
                "index": str(i + 1),
                "title": str(item.get("title", "")).strip(),
                "url": str(item.get("url", "")).strip(),
            }
            for i, item in enumerate(items[:10])
            if item.get("url")
        ]

    def set_emails(self, emails: list[dict[str, Any]], user_id: str = "default") -> None:
        st = self.get(user_id)
        st.last_emails = [
            {
                "id": str(e.get("id", "")),
                "subject": str(e.get("subject", "")),
                "from": str(e.get("from", "")),
            }
            for e in emails[:10]
        ]

    def add_created_path(self, path: str, user_id: str = "default") -> None:
        st = self.get(user_id)
        if path and path not in st.last_created_paths:
            st.last_created_paths.insert(0, path)
            st.last_created_paths = st.last_created_paths[:10]

    def resolve_ordinal_result(self, text: str, user_id: str = "default") -> dict[str, str] | None:
        """Resolve phrases like 'play the second one' or 'open number 3' from recent search results."""
        st = self.get(user_id)
        if not st.last_search_results:
            return None
        low = text.lower().strip()
        m = re.search(
            r"\b(?:the\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|number\s+[1-5]|[1-5])\s*(?:one|video|result|link|paper|item)?\b",
            low,
        )
        if not m:
            if any(p in low for p in ("open it", "play it", "open that", "play that")):
                return st.last_search_results[0]
            return None
        token = m.group(1).replace("number", "").strip()
        idx = _ORDINAL_MAP.get(token)
        if not idx or idx > len(st.last_search_results):
            return None
        return st.last_search_results[idx - 1]

    def format_context_note(self, user_id: str = "default") -> str:
        st = self.get(user_id)
        lines: list[str] = []
        if st.last_search_results:
            preview = "; ".join(
                f"{r['index']}. {r['title'] or r['url']} ({r['url']})"
                for r in st.last_search_results[:5]
            )
            lines.append(f"Recent search ({st.last_search_site or 'web'} '{st.last_search_query}'): {preview}")
        if st.last_created_paths:
            lines.append(f"Recently created files/folders: {', '.join(st.last_created_paths[:4])}")
        if st.last_emails:
            em = "; ".join(f"{e['subject']} ({e['from']})" for e in st.last_emails[:3])
            lines.append(f"Recent emails: {em}")
        return "\n".join(lines)


working_memory = WorkingMemory()
