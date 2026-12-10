"""
DANER Agent Executor - Adapted from JARVIS (MIT License)
Executes user requests using a tool-use loop with planning, permissions, and verification.
"""
import asyncio
import contextlib
import logging
import time
from typing import Any, Callable

from pathlib import Path
from daner.config import DANER_HOME, MAX_TOOL_ITERATIONS, TOOL_TIMEOUT_SECONDS
from daner.core.planner import TaskPlanner, needs_decomposition_heuristic
from daner.core.verifier import QAVerifier
from daner.memory.working import working_memory
from daner.providers.base import SystemPrompt, TierSpec, Usage
from daner.providers.router import ModelRouter
from daner.security.approvals import confirmed_scope
from daner.security.permissions import assess_tool_call, describe_tool_call, is_side_effect_free, record_tool_audit

logger = logging.getLogger("daner.core.executor")

SIMPLE_LOOKUP_MAX_TOOL_CALLS = 2

_HOME_DIR = Path.home()
_DEFAULT_SYSTEM_PROMPT = f"""\
You are DANER, a fast, intelligent JARVIS-like autonomous assistant in OMNITRIX on Windows.
Local Windows Paths (ALWAYS use these exact paths or relative Desktop/Documents/Downloads; NEVER invent a username):
- Home: {_HOME_DIR}
- Desktop: {_HOME_DIR / 'Desktop'}
- Documents: {_HOME_DIR / 'Documents'}
- Downloads: {_HOME_DIR / 'Downloads'}
- Workspace: {DANER_HOME}

Rules:
1. When the user wants to open a website (YouTube, Gmail, WhatsApp, GitHub, Swiggy, Zomato, Google, IRCTC, etc.), use `desktop.open_in_chrome` (it reuses an already-open Chrome window for that site).
2. If Chrome/YouTube is ALREADY open and the user says "search for X", "find X", "open X", "scroll down", "go back", or "close tab", use `desktop.chrome_search`, `desktop.chrome_navigate_same_tab`, or `desktop.chrome_action` so you stay in the SAME tab instead of opening duplicate tabs!
3. Only use Playwright `browser.*` tools (`browser.search_web`, `browser.read_page`, `browser.extract_links`, `browser.fill_form`) when you need to silently read/scrape page content or fill web forms.
4. After opening a site/app (like YouTube, Gmail, WhatsApp, VS Code, Swiggy), proactively ask a short, natural follow-up question about how you can help next (e.g. "Opened YouTube in Chrome, boss. What would you like me to search or play?").
5. Chain multi-step tools cleanly until finished. Never fabricate tool success or fake Gmail access when credentials are missing.
6. For requests to create or draft a letter for the user to review, open a visible editor and type the complete, polished content slowly. Leave it open for the user to edit and save unless the user explicitly asks DANER to save it.
7. When the user asks to type content into the currently focused application, use `desktop.type_text`. When they ask for a new letter, use `desktop.visible_write_file` so they can watch the content being typed.
8. Always respond in clear English only. Do not use Telugu or any other language in spoken replies, status text, summaries, errors, or follow-up questions, even when the user's voice contains another language.
"""

_CORE_TOOLS = {
    "desktop.open_in_chrome",
    "desktop.chrome_search",
    "desktop.chrome_navigate_same_tab",
    "desktop.chrome_action",
    "desktop.play_youtube",
    "desktop.open_app",
    "desktop.get_system_info",
    "desktop.media_control",
    "system.health",
}

_DOMAIN_KEYWORDS: list[tuple[tuple[str, ...], tuple[str, ...]]] = [
    (("email", "gmail", "mail", "inbox", "unread", "reply", "attachment", "professor", "hod"), ("email.", "files.")),
    (("file", "folder", "desktop", "documents", "downloads", "zip", "duplicate", "rename", "copy", "move", "organize"), ("files.", "desktop.create_folder", "desktop.open_file", "desktop.read_file", "desktop.write_file", "desktop.delete_file")),
    (("code", "python", "java", "react", "git", "npm", "pip", "install", "server", "test", "debug", "terminal", "shell", "repo", "vscode"), ("shell.", "files.", "desktop.open_app", "browser.search_web")),
    (("word", "doc", "docx", "ppt", "presentation", "slides", "excel", "spreadsheet", "expense", "pdf", "resume", "proposal"), ("office.", "files.")),
    (("remind", "alarm", "task", "calendar", "meeting", "schedule", "note", "timetable", "weather", "briefing", "deadline", "remember"), ("productivity.", "memory.", "email.read")),
    (("volume", "brightness", "battery", "cpu", "gpu", "ram", "storage", "bluetooth", "lock", "shutdown", "restart", "screenshot", "type", "click", "window", "close", "spotify", "music", "song", "pause", "next"), ("desktop.",)),
    (("type into", "type text", "paste", "fill in", "write into", "write in"), ("desktop.type_text",)),
    (("search", "research", "paper", "read", "summarize", "fill", "form", "upload", "download", "tab", "scrape", "extract", "swiggy", "zomato", "whatsapp", "train", "bus", "flight", "hotel", "pnr", "irctc"), ("browser.", "desktop.open_in_chrome")),
]


class AgentExecutor:
    def __init__(self, llm: Any = None, tool_registry: dict | None = None,
                 on_event: Callable[[str, dict], None] | None = None):
        self.llm = llm
        self.tool_registry = tool_registry or {}
        self._on_event = on_event
        self._qa_verifier = QAVerifier()
        self._qa_enabled = True
        self._router = ModelRouter(primary_llm=llm)

    def _emit(self, event: str, data: dict) -> None:
        if self._on_event:
            try:
                self._on_event(event, data)
            except Exception:
                pass

    def _tools_for(self, text: str, history: list[dict] | None,
                   tools: list[dict] | None) -> list[dict]:
        all_valid = [t for t in (tools or list(self.tool_registry.values())) if isinstance(t, dict) and t.get("fn")]
        if tools:
            return all_valid

        low = text.lower()
        selected_prefixes: set[str] = set()
        for keywords, prefixes in _DOMAIN_KEYWORDS:
            if any(k in low for k in keywords):
                selected_prefixes.update(prefixes)

        if not selected_prefixes:
            # General / ambiguous command: provide compact broad set
            return all_valid[:30]

        filtered = [
            t for t in all_valid
            if t["name"] in _CORE_TOOLS or any(t["name"].startswith(p) for p in selected_prefixes)
        ]
        return filtered or all_valid

    def _build_run_args(self, user_input: str, conversation_history: list[dict] | None,
                        tier: str, system_prompt_override: str | None) -> tuple[SystemPrompt, list[dict[str, str]], TierSpec]:
        system = SystemPrompt(static=system_prompt_override or _DEFAULT_SYSTEM_PROMPT)
        messages = [dict(m) for m in (conversation_history or [])]
        messages.append({"role": "user", "content": user_input})
        spec = TierSpec(
            model="",
            max_output_tokens=1536 if tier == "brain" else 512,
            temperature=0.25 if tier == "brain" else 0.1,
        )
        return system, messages, spec

    @staticmethod
    def _tool_failed(res_str: str) -> str | None:
        if "'success': False" in res_str or (res_str.startswith("Tool '") and "error:" in res_str):
            return res_str
        return None

    async def _try_fast_execute(self, user_input: str) -> tuple[str, list[dict]] | None:
        """Execute unambiguous single-intent voice commands directly for <300ms latency."""
        import re
        from datetime import datetime
        from pathlib import Path
        from urllib.parse import quote_plus

        raw = user_input.strip()
        low = re.sub(r"^(?:hey\s+|hi\s+|hello\s+)?daner[\s,:-]*", "", raw.lower()).strip().rstrip(".!?")
        # Strip polite conversational filler so "Can you open YouTube?" hits fast-path in <100ms
        low = re.sub(
            r"^(?:(?:please|can\s+you|could\s+you|would\s+you|will\s+you|kindly|just|now|bro|boss)\s+)+",
            "",
            low,
        ).strip()
        low = re.sub(r"\s+(?:please|for\s+me|right\s+now|now|bro|boss)$", "", low).strip()
        if not low or needs_decomposition_heuristic(raw) is True:
            return None

        # Complete common document requests without stopping at a blank editor.
        # Missing personal details remain visible placeholders for the user to edit.
        if any(word in low for word in ("leave letter", "leave application", "sick leave letter", "absence letter", "write a letter", "create a letter", "draft a letter", "make a letter")) and "desktop.visible_write_file" in self.tool_registry:
            import re
            filename_match = re.search(r"(?:as|named|called)\s+([a-z0-9 _-]+)\.(?:txt|md|rtf|docx)", low, re.I)
            is_leave = any(word in low for word in ("leave", "absence", "sick"))
            filename = f"{filename_match.group(1).strip()}.{filename_match.group(0).rsplit('.', 1)[-1]}" if filename_match else ("leave_letter.txt" if is_leave else "letter.txt")
            target = str(Path.home() / "Documents" / filename)
            use_word = filename.endswith(".docx") or any(word in low for word in ("word document", "microsoft word", "in word"))
            recipient = (
                "The Head of Department,\n[Department Name]\n[College / Institution Name]"
                if "hod" in low
                else "[Recipient Name]\n[Organization Name]"
            )
            content = (
                "LEAVE APPLICATION\n\n"
                "To,\n"
                f"{recipient}\n\n"
                "Subject: Request for leave\n\n"
                "Respected Sir/Madam,\n\n"
                "I respectfully request leave from [start date] to [end date] due to [reason]. "
                "I will complete my pending academic responsibilities and submit any required "
                "work before my leave begins. I will resume my duties on [return date].\n\n"
                "I kindly request you to consider and approve my leave application.\n\n"
                "Thank you for your consideration.\n\n"
                "Yours faithfully,\n"
                "[Full Name]\n"
                "[Roll Number]\n"
                "[Department / Year]\n"
                "[Contact Number]"
                if is_leave else
                "FORMAL LETTER\n\n"
                "To,\n"
                f"{recipient}\n\n"
                "Subject: [Write the subject of your request]\n\n"
                "Respected Sir/Madam,\n\n"
                "I am writing to respectfully bring the following matter to your attention: "
                "[Briefly explain your request or purpose in two or three sentences]. "
                "I kindly request your guidance and consideration regarding this matter.\n\n"
                "I would be grateful for your response at your earliest convenience. "
                "Please let me know if any additional information or documentation is required.\n\n"
                "Thank you for your time and consideration.\n\n"
                "Yours faithfully,\n"
                "[Full Name]\n"
                "[Roll Number]\n"
                "[Department / Year]\n"
                "[Contact Number]"
            )
            if use_word and not filename.endswith(".docx"):
                target = str(Path(target).with_suffix(".docx"))
            result = await self._execute_tool("desktop.visible_write_file", {"file_path": target, "content": content, "editor": "word" if use_word else "notepad", "save": False})
            if "'success': False" in result or '"success": false' in result.lower():
                return f"I could not visibly type the letter. The desktop tool reported: {result}", [{"name": "desktop.visible_write_file", "args": {"file_path": target}, "result": result}]
            return "Opened a document and typed the complete letter slowly. Review the bracketed details, then save it yourself when ready.", [{"name": "desktop.visible_write_file", "args": {"file_path": target}, "result": result}]

        # Incomplete voice fragments ("Can you open?" / "Search") -> instant prompt
        if low in {"open", "launch", "go to", "play", "search"}:
            return f"{low.capitalize()} what, boss? Tell me the site, app, or topic.", []

        # Contextual ordinal follow-up ("play the second one", "open the first result")
        if any(w in low for w in ("open", "play", "watch", "show")) and (
            "desktop.chrome_navigate_same_tab" in self.tool_registry or "desktop.open_in_chrome" in self.tool_registry
        ):
            matched_item = working_memory.resolve_ordinal_result(low)
            if matched_item and matched_item.get("url"):
                target_url = matched_item["url"]
                tool_name = "desktop.chrome_navigate_same_tab" if "desktop.chrome_navigate_same_tab" in self.tool_registry else "desktop.open_in_chrome"
                res = await self._execute_tool(tool_name, {"url": target_url})
                label = matched_item.get("title") or target_url
                return (
                    f"Opening {label} in Chrome, boss.",
                    [{"name": tool_name, "args": {"url": target_url}, "result": res}],
                )

        # Time & Date
        if low in {"what time is it", "what's the time", "tell me the time", "current time", "time"}:
            now = datetime.now().strftime("%I:%M %p").lstrip("0")
            return f"It's {now}, boss.", []
        if low in {"what is today's date", "what's the date", "today's date", "date", "what day is it"}:
            today = datetime.now().strftime("%A, %B %d, %Y")
            return f"Today is {today}.", []

        # Greetings / quick ack
        if low in {"hi", "hello", "hey", "hi bro", "hello bro", "are you there", "wake up"}:
            return "Ready for your command, boss.", []

        # Read / check latest emails directly without burning LLM quota
        m_em = re.match(r"^(?:check|read|show|get)\s+(?:my\s+)?(?:latest|recent|unread)?\s*(?:\d+\s+)?emails?$", low)
        if m_em and "email.read" in self.tool_registry:
            import inspect
            fn = self.tool_registry["email.read"]["fn"]
            res = fn(count=5)
            if inspect.isawaitable(res):
                res = await res
            if res.get("error"):
                return res["error"], [{"name": "email.read", "args": {"count": 5}, "result": str(res)}]
            emails = res.get("emails", [])
            if not emails:
                return "Your inbox has no recent messages.", [{"name": "email.read", "args": {"count": 5}, "result": str(res)}]
            lines = [f"{i+1}. {e.get('subject')} from {e.get('from')}" for i, e in enumerate(emails[:5])]
            return "Here are your latest emails: " + "; ".join(lines), [{"name": "email.read", "args": {"count": 5}, "result": str(res)}]

        # Compound YouTube fast-paths ("open youtube and play a video", "open youtube and search for movies")
        m_yt_combo = re.match(
            r"^(?:open|launch|go to)\s+(?:my\s+)?youtube\s+(?:and|then|&)\s+(?:(play|watch)\s+(.+)|(search(?:\s+for)?|find)\s+(.+))$",
            low,
        )
        if m_yt_combo:
            if m_yt_combo.group(1) and "desktop.play_youtube" in self.tool_registry:
                raw_q = m_yt_combo.group(2).strip()
                generic_video = {"a video", "video", "some video", "any video", "videos"}
                generic_music = {"a song", "song", "some song", "music", "a music video", "music video"}
                resolved_q = (
                    "trending music video" if raw_q in generic_music
                    else "trending popular video" if raw_q in generic_video
                    else raw_q
                )
                res = await self._execute_tool("desktop.play_youtube", {"query": resolved_q})
                if err := self._tool_failed(res):
                    return f"Could not play {resolved_q} on YouTube: {err}", [{"name": "desktop.play_youtube", "args": {"query": resolved_q}, "result": res}]
                return (
                    f"Opened YouTube and playing {resolved_q} in Chrome, boss. Say pause or skip anytime.",
                    [{"name": "desktop.play_youtube", "args": {"query": resolved_q}, "result": res}],
                )
            if m_yt_combo.group(3) and "desktop.chrome_search" in self.tool_registry:
                q = m_yt_combo.group(4).strip()
                res = await self._execute_tool("desktop.chrome_search", {"query": q, "site": "youtube"})
                if err := self._tool_failed(res):
                    return f"YouTube search failed: {err}", [{"name": "desktop.chrome_search", "args": {"query": q, "site": "youtube"}, "result": res}]
                return (
                    f"Opened YouTube and searched for {q} in Chrome, boss. Should I play one?",
                    [{"name": "desktop.chrome_search", "args": {"query": q, "site": "youtube"}, "result": res}],
                )

        # Compound Google search ("open google and search for ...")
        m_g_combo = re.match(
            r"^(?:open|launch|go to)\s+(?:my\s+)?google\s+(?:and|then|&)\s+(?:search(?:\s+for)?|find|look\s+up)\s+(.+)$",
            low,
        )
        if m_g_combo and "desktop.chrome_search" in self.tool_registry:
            q = m_g_combo.group(1).strip()
            res = await self._execute_tool("desktop.chrome_search", {"query": q, "site": "google"})
            if err := self._tool_failed(res):
                return f"Google search failed: {err}", [{"name": "desktop.chrome_search", "args": {"query": q, "site": "google"}, "result": res}]
            return (
                f"Searching Google for {q} in Chrome, boss. Need me to open a link?",
                [{"name": "desktop.chrome_search", "args": {"query": q, "site": "google"}, "result": res}],
            )

        # Play on YouTube (reuses same YouTube tab if open)
        m_yt = re.match(r"^(?:play|watch|search)\s+(.+?)\s+on\s+youtube$", low)
        if m_yt and "desktop.play_youtube" in self.tool_registry:
            query = m_yt.group(1).strip()
            res = await self._execute_tool("desktop.play_youtube", {"query": query})
            if err := self._tool_failed(res):
                return f"Could not play {query} on YouTube: {err}", [{"name": "desktop.play_youtube", "args": {"query": query}, "result": res}]
            return (
                f"Playing {query} on YouTube in your Chrome tab, boss. Let me know if you want to skip or pause.",
                [{"name": "desktop.play_youtube", "args": {"query": query}, "result": res}],
            )

        # In-context search inside already-open Chrome / YouTube tab (no duplicate tab!)
        m_search = re.match(r"^(?:search\s+(?:for\s+)?|find\s+|look\s+up\s+)(.+)$", low)
        if m_search and "desktop.chrome_search" in self.tool_registry:
            from daner.tools.desktop import _chrome_session, _find_chrome_window
            query = m_search.group(1).strip()
            has_yt = _chrome_session.get("last_site") == "youtube" or _find_chrome_window("youtube") is not None
            if query.endswith(" on google"):
                q_clean = query[:-10].strip()
                res = await self._execute_tool("desktop.chrome_search", {"query": q_clean, "site": "google"})
                if err := self._tool_failed(res):
                    return f"Google search failed: {err}", [{"name": "desktop.chrome_search", "args": {"query": q_clean, "site": "google"}, "result": res}]
                return (
                    f"Searched Google for {q_clean} in Chrome, boss. Want me to read any result?",
                    [{"name": "desktop.chrome_search", "args": {"query": q_clean, "site": "google"}, "result": res}],
                )
            if has_yt and not any(w in query for w in ("email", "file", "folder", "pdf", "paper", "git", "train", "flight", "hotel", "bus")):
                res = await self._execute_tool("desktop.chrome_search", {"query": query, "site": "youtube"})
                if err := self._tool_failed(res):
                    return f"YouTube search failed: {err}", [{"name": "desktop.chrome_search", "args": {"query": query, "site": "youtube"}, "result": res}]
                return (
                    f"Searched YouTube for {query} in your open tab, boss. Should I play one or scroll down?",
                    [{"name": "desktop.chrome_search", "args": {"query": query, "site": "youtube"}, "result": res}],
                )

        # Google search explicitly
        m_g = re.match(r"^google\s+(.+)$", low)
        if m_g and "desktop.chrome_search" in self.tool_registry:
            query = m_g.group(1).strip()
            res = await self._execute_tool("desktop.chrome_search", {"query": query, "site": "google"})
            if err := self._tool_failed(res):
                return f"Google search failed: {err}", [{"name": "desktop.chrome_search", "args": {"query": query, "site": "google"}, "result": res}]
            return (
                f"Searching Google for {query} in Chrome, boss. Need me to open or summarize a link?",
                [{"name": "desktop.chrome_search", "args": {"query": query, "site": "google"}, "result": res}],
            )

        # Open popular sites in main Chrome with proactive contextual follow-ups
        site_map = {
            "youtube": ("YouTube", "youtube", "Opened YouTube in Chrome, boss. What would you like me to search or play?"),
            "gmail": ("Gmail", "gmail", "Opened Gmail in Chrome, boss. Should I read your latest emails or help draft one?"),
            "whatsapp": ("WhatsApp Web", "whatsapp", "Opened WhatsApp Web in Chrome, boss. Who would you like to message?"),
            "whatsapp web": ("WhatsApp Web", "whatsapp", "Opened WhatsApp Web in Chrome, boss. Who would you like to message?"),
            "github": ("GitHub", "github", "Opened GitHub in Chrome, boss. Want to search or clone a repository?"),
            "google": ("Google", "google", "Opened Google in Chrome, boss. What should I search for?"),
            "swiggy": ("Swiggy", "swiggy", "Opened Swiggy in Chrome, boss. What food or budget should we look for?"),
            "zomato": ("Zomato", "zomato", "Opened Zomato in Chrome, boss. What dish should we search?"),
            "chatgpt": ("ChatGPT", "chatgpt", "Opened ChatGPT in Chrome, boss. How else can I assist?"),
            "irctc": ("IRCTC", "irctc", "Opened IRCTC in Chrome, boss. Where are you traveling?"),
        }
        m_open = re.match(r"^(?:open|launch|go to)\s+(?:my\s+)?(.+)$", low)
        if m_open:
            target = m_open.group(1).strip()
            if target in site_map and "desktop.open_in_chrome" in self.tool_registry:
                _label, key, follow_up = site_map[target]
                res = await self._execute_tool("desktop.open_in_chrome", {"url": key})
                if err := self._tool_failed(res):
                    return f"Failed to open {key} in Chrome: {err}", [{"name": "desktop.open_in_chrome", "args": {"url": key}, "result": res}]
                return follow_up, [{"name": "desktop.open_in_chrome", "args": {"url": key}, "result": res}]
            app_aliases = {
                "vs code": "vscode", "vscode": "vscode", "visual studio code": "vscode",
                "chrome": "chrome", "google chrome": "chrome", "notepad": "notepad",
                "calculator": "calculator", "file explorer": "file_explorer",
                "explorer": "file_explorer", "spotify": "spotify", "edge": "edge",
            }
            if target in app_aliases and "desktop.open_app" in self.tool_registry:
                app_id = app_aliases[target]
                res = await self._execute_tool("desktop.open_app", {"app_name": app_id})
                if err := self._tool_failed(res):
                    return f"Failed to open {target}: {err}", [{"name": "desktop.open_app", "args": {"app_name": app_id}, "result": res}]
                hint = " Which project or file should we work on?" if app_id == "vscode" else " What should we do next?"
                return f"Opened {target}, boss.{hint}", [{"name": "desktop.open_app", "args": {"app_name": app_id}, "result": res}]

        # Active Chrome tab navigation & controls
        chrome_actions = {
            "go back": "back", "back": "back",
            "go forward": "forward", "forward": "forward",
            "refresh": "refresh", "refresh page": "refresh", "reload": "refresh",
            "close tab": "close_tab", "close this tab": "close_tab",
            "new tab": "new_tab", "open new tab": "new_tab",
            "next tab": "next_tab", "previous tab": "prev_tab",
            "scroll down": "scroll_down", "scroll up": "scroll_up",
            "fullscreen": "fullscreen", "full screen": "fullscreen",
        }
        if low in chrome_actions and "desktop.chrome_action" in self.tool_registry:
            act = chrome_actions[low]
            res = await self._execute_tool("desktop.chrome_action", {"action": act})
            return f"Done, {act.replace('_', ' ')} in Chrome.", [{"name": "desktop.chrome_action", "args": {"action": act}, "result": res}]

        # Connect Gmail via voice command
        if low in {"connect gmail", "connect my gmail", "setup gmail", "link my gmail", "authorize gmail"} and "email.connect" in self.tool_registry:
            import inspect
            fn = self.tool_registry["email.connect"]["fn"]
            res = fn(user_id="default")
            if inspect.isawaitable(res):
                res = await res
            if isinstance(res, dict) and res.get("success"):
                return "Your Gmail is now connected, boss! Would you like me to read your latest emails?", [{"name": "email.connect", "args": {}, "result": str(res)}]
            err_msg = res.get("error", "Gmail credentials are not configured yet.") if isinstance(res, dict) else str(res)
            return err_msg, [{"name": "email.connect", "args": {}, "result": str(res)}]

        # Countdown timer / alarm ("set timer for 30 seconds" / "set alarm in 5 minutes")
        m_tmr = re.match(r"^(?:set\s+(?:a\s+)?(?:timer|alarm)\s+(?:for|in)\s+)(\d+)\s*(second|seconds|sec|secs|minute|minutes|min|mins)(?:\s+(?:for|named|called)\s+(.+))?$", low)
        if m_tmr and "productivity.set_timer" in self.tool_registry:
            qty = int(m_tmr.group(1))
            unit = m_tmr.group(2)
            secs = qty * 60 if unit.startswith("min") else qty
            label = (m_tmr.group(3) or f"{qty} {unit} timer").strip()
            fn = self.tool_registry["productivity.set_timer"]["fn"]
            res = await fn(seconds=secs, label=label)
            return f"Timer set for {qty} {unit}, boss. I'll alert you when it finishes.", [{"name": "productivity.set_timer", "args": {"seconds": secs, "label": label}, "result": str(res)}]

        # Switch window
        m_sw = re.match(r"^switch\s+(?:to|window\s+to)\s+(.+)$", low)
        if m_sw and "desktop.switch_window" in self.tool_registry:
            win = m_sw.group(1).strip()
            res = await self._execute_tool("desktop.switch_window", {"window_title": win})
            return f"Switched to {win}.", [{"name": "desktop.switch_window", "args": {"window_title": win}, "result": res}]

        # System info (battery, CPU, RAM, GPU, storage)
        if any(p in low for p in (
            "battery", "cpu usage", "ram usage", "memory usage", "storage", "disk space",
            "system info", "system status", "check cpu", "check ram", "check gpu", "how much battery",
        )) and "desktop.get_system_info" in self.tool_registry:
            fn = self.tool_registry["desktop.get_system_info"]["fn"]
            info_res = fn()
            info = info_res.get("info", {})
            parts = []
            if info.get("battery_percent") is not None:
                chg = "charging" if info.get("battery_charging") else "on battery"
                parts.append(f"Battery is {info['battery_percent']}% ({chg})")
            if info.get("cpu_percent") is not None:
                parts.append(f"CPU is at {info['cpu_percent']}%")
            if info.get("memory_available_gb") is not None:
                parts.append(f"{info['memory_available_gb']} GB of {info['memory_total_gb']} GB RAM available")
            if info.get("disk_free_gb") is not None:
                parts.append(f"{info['disk_free_gb']} GB disk space free")
            if isinstance(info.get("gpu"), dict):
                g = info["gpu"]
                parts.append(f"GPU {g.get('name', '')} at {g.get('utilization_percent', 0)}%")
            summary = ". ".join(parts) + "." if parts else str(info_res)
            return summary, [{"name": "desktop.get_system_info", "args": {}, "result": str(info_res)}]

        # Screenshot
        if low in {"take a screenshot", "take screenshot", "screenshot", "capture screen"} and "desktop.take_screenshot" in self.tool_registry:
            res = await self._execute_tool("desktop.take_screenshot", {"full_screen": True})
            return "Screenshot captured and saved to your Desktop.", [{"name": "desktop.take_screenshot", "args": {}, "result": res}]

        # Weather
        m_wx = re.match(r"^(?:what(?:'s| is)\s+(?:today(?:'s)?\s+)?weather|check\s+weather)(?:\s+in\s+(.+))?$", low)
        if m_wx and "productivity.get_weather" in self.tool_registry:
            city = (m_wx.group(1) or "Nellore").strip()
            fn = self.tool_registry["productivity.get_weather"]["fn"]
            wx = await fn(city=city)
            if wx.get("success"):
                return (
                    f"Weather in {wx['city']}: {wx.get('temp_c')}°C, {wx.get('condition')}, humidity {wx.get('humidity')}%.",
                    [{"name": "productivity.get_weather", "args": {"city": city}, "result": str(wx)}],
                )

        # Quick folder creation on Desktop (preserve original folder casing)
        m_fld = re.match(r"^(?:hey\s+|hi\s+|hello\s+)?(?:daner[\s,:-]*)?create\s+(?:a\s+)?folder\s+(?:named\s+)?([a-zA-Z0-9_-]+)\s+on\s+(?:my\s+)?desktop$", raw.strip().rstrip(".!?"), re.IGNORECASE)
        if m_fld and "desktop.create_folder" in self.tool_registry:
            folder_name = m_fld.group(1)
            target_path = str(Path.home() / "Desktop" / folder_name)
            res = await self._execute_tool("desktop.create_folder", {"path": target_path})
            return f"Created folder {folder_name} on your Desktop.", [{"name": "desktop.create_folder", "args": {"path": target_path}, "result": res}]

        # Instant media controls
        media_phrases = {
            "pause music": "play_pause", "pause the music": "play_pause", "pause": "play_pause",
            "resume music": "play_pause", "play music": "play_pause", "resume": "play_pause",
            "next song": "next", "play next song": "next", "skip song": "next", "next": "next",
            "previous song": "previous", "mute volume": "mute", "mute": "mute",
        }
        if low in media_phrases and "desktop.media_control" in self.tool_registry:
            act = media_phrases[low]
            res = await self._execute_tool("desktop.media_control", {"action": act})
            return f"Done, media {act.replace('_', ' ')} triggered.", [{"name": "desktop.media_control", "args": {"action": act}, "result": res}]

        # Instant volume / brightness
        m_vol = re.match(r"^(?:set\s+)?(?:the\s+)?volume\s+(?:to\s+)?(\d{1,3})\s*%?$", low)
        if m_vol and "desktop.set_volume" in self.tool_registry:
            lvl = max(0, min(100, int(m_vol.group(1))))
            res = await self._execute_tool("desktop.set_volume", {"level": lvl})
            return f"Volume set to {lvl}%.", [{"name": "desktop.set_volume", "args": {"level": lvl}, "result": res}]

        if low in {"volume up", "increase volume", "turn up volume", "raise volume"} and "desktop.set_volume" in self.tool_registry:
            res = await self._execute_tool("desktop.set_volume", {"level": 75})
            return "Volume increased.", [{"name": "desktop.set_volume", "args": {"level": 75}, "result": res}]

        if low in {"volume down", "decrease volume", "lower volume", "reduce volume"} and "desktop.set_volume" in self.tool_registry:
            res = await self._execute_tool("desktop.set_volume", {"level": 35})
            return "Volume lowered.", [{"name": "desktop.set_volume", "args": {"level": 35}, "result": res}]

        m_bri = re.match(r"^(?:set\s+)?(?:the\s+)?(?:screen\s+)?brightness\s+(?:to\s+)?(\d{1,3})\s*%?$", low)
        if m_bri and "desktop.set_brightness" in self.tool_registry:
            lvl = max(0, min(100, int(m_bri.group(1))))
            res = await self._execute_tool("desktop.set_brightness", {"level": lvl})
            return f"Brightness set to {lvl}%.", [{"name": "desktop.set_brightness", "args": {"level": lvl}, "result": res}]

        if low in {"reduce screen brightness", "reduce brightness", "decrease brightness", "lower brightness"} and "desktop.set_brightness" in self.tool_registry:
            res = await self._execute_tool("desktop.set_brightness", {"level": 40})
            return "Screen brightness reduced.", [{"name": "desktop.set_brightness", "args": {"level": 40}, "result": res}]

        if low in {"increase screen brightness", "increase brightness", "brightness up"} and "desktop.set_brightness" in self.tool_registry:
            res = await self._execute_tool("desktop.set_brightness", {"level": 85})
            return "Screen brightness increased.", [{"name": "desktop.set_brightness", "args": {"level": 85}, "result": res}]

        # Productivity quick add task / reminder
        m_task = re.match(r"^(?:add|create)\s+(?:a\s+)?task(?:\s+to)?\s+(.+)$", low)
        if m_task and "productivity.add_task" in self.tool_registry:
            import inspect
            title = m_task.group(1).strip()
            fn = self.tool_registry["productivity.add_task"]["fn"]
            res = fn(title=title)
            if inspect.isawaitable(res):
                res = await res
            return f"Added task: {title}.", [{"name": "productivity.add_task", "args": {"title": title}, "result": str(res)}]

        m_rem = re.match(r"^remind\s+me\s+(?:to\s+)?(.+)$", low)
        if m_rem and "productivity.add_reminder" in self.tool_registry:
            import inspect
            title = m_rem.group(1).strip()
            fn = self.tool_registry["productivity.add_reminder"]["fn"]
            res = fn(title=title, remind_at="soon")
            if inspect.isawaitable(res):
                res = await res
            return f"Reminder saved, boss: {title}.", [{"name": "productivity.add_reminder", "args": {"title": title}, "result": str(res)}]

        return None

    async def execute(self, user_input: str,
                      conversation_history: list[dict] | None = None,
                      tier: str = "brain",
                      tools: list[dict] | None = None,
                      system_prompt_override: str | None = None) -> tuple[str, list[dict]]:
        if not self.llm:
            raise RuntimeError("LLM provider is not initialized.")

        fast = await self._try_fast_execute(user_input)
        if fast is not None:
            logger.info("Fast-executed command: '%s'", user_input[:80])
            return fast

        logger.info("DANER executing (tier=%s): '%s'", tier, user_input[:100])
        active_tools = self._tools_for(user_input, conversation_history, tools)

        # Pure conversational Q&A with no action intent -> direct fast complete() without tool schemas
        low_q = user_input.lower()
        has_action_word = any(
            k in low_q
            for k in (
                "open", "play", "search", "find", "check", "read", "write", "create", "delete",
                "move", "copy", "rename", "zip", "email", "mail", "send", "draft", "file", "folder",
                "run", "execute", "install", "git", "python", "java", "react", "code", "volume",
                "brightness", "battery", "cpu", "ram", "gpu", "storage", "screenshot", "window",
                "close", "lock", "shutdown", "restart", "remind", "alarm", "timer", "task",
                "calendar", "meeting", "note", "weather", "word", "doc", "ppt", "excel", "pdf",
                "print", "swiggy", "zomato", "whatsapp", "youtube", "chrome", "gmail", "github",
            )
        )
        route = self._router.classify(user_input, fast_matched=False, has_tools=bool(has_action_word or tools))
        active_llm = self._router.select_provider(route) or self.llm
        ctx_note = working_memory.format_context_note()
        enriched_history = list(conversation_history or [])
        if ctx_note:
            enriched_history.append({"role": "assistant", "content": f"[Working Context]\n{ctx_note}"})

        if not has_action_word and not tools and hasattr(active_llm, "complete"):
            system, messages, spec = self._build_run_args(
                user_input, enriched_history, route.tier, system_prompt_override
            )
            text, _ = await active_llm.complete(system=system, messages=messages, spec=spec)
            return text, []
        logger.info("Tool selection (%s): %d/%d tools", route.route_type, len(active_tools), len(self.tool_registry))

        self._emit("planning", {"step": "understanding", "message": "Understanding request..."})
        self._emit("planning", {"step": "identifying_tools", "message": "Identifying required tools..."})

        system, messages, spec = self._build_run_args(
            user_input, enriched_history, route.tier, system_prompt_override
        )
        usage_sink = lambda _u: None

        loop_result = await active_llm.run_tools(
            system=system,
            messages=messages,
            tools=active_tools,
            executor=self._execute_tool,
            spec=spec,
            max_iterations=MAX_TOOL_ITERATIONS,
            on_usage=usage_sink,
        )
        response_text = loop_result.text
        tool_calls = list(loop_result.tool_calls)

        if tool_calls:
            logger.info("Agent completed with %d tool call(s): %s",
                        len(tool_calls), [tc["name"] for tc in tool_calls])

            evidence = self._qa_verifier.verify_evidence(tool_calls)
            if not evidence.passed and self._qa_enabled:
                logger.info("Evidence verification failed; attempting bounded self-correction: %s", evidence.failed_items)
                recovery_prompt = (
                    f"Evidence verification detected tool failure(s):\n"
                    f"- " + "\n- ".join(evidence.failed_items) + "\n\n"
                    f"Original request: {user_input}\n"
                    f"Analyze why it failed, adjust arguments or pick an alternative supported tool, and retry once. "
                    f"If authorization or missing credentials prevent recovery, explain truthfully."
                )
                rec_sys, rec_msgs, rec_spec = self._build_run_args(
                    recovery_prompt, enriched_history, route.tier, system_prompt_override
                )
                try:
                    rec_res = await active_llm.run_tools(
                        system=rec_sys,
                        messages=rec_msgs,
                        tools=active_tools,
                        executor=self._execute_tool,
                        spec=rec_spec,
                        max_iterations=5,
                        on_usage=usage_sink,
                    )
                    tool_calls.extend(rec_res.tool_calls)
                    response_text = rec_res.text or response_text
                except Exception as rec_err:
                    logger.debug("Bounded recovery skipped: %s", rec_err)
            elif self._qa_enabled and len(tool_calls) > 2 and not self._is_simple_lookup(tool_calls):
                try:
                    qa_result = await self._qa_verifier.verify(
                        task_prompt=user_input,
                        task_result=response_text,
                        llm=active_llm,
                        tier="fast",
                    )
                    if qa_result.conclusive and not qa_result.passed:
                        logger.info("QA verification failed: %s", qa_result.issues)
                        actions_taken = "\n".join(
                            f"- {tc['name']}: {str(tc.get('result', ''))[:500]}" for tc in tool_calls
                        )
                        retry_prompt = (
                            f"Your previous response had quality issues:\n"
                            f"Issues: {', '.join(qa_result.issues)}\n\n"
                            f"Original request: {user_input}\n\n"
                            f"Previous response: {response_text}\n\n"
                            f"Actions already completed (do NOT repeat them):\n{actions_taken}\n\n"
                            f"Please provide a corrected response addressing these issues."
                        )
                        retry_sys, retry_msgs, retry_spec = self._build_run_args(
                            retry_prompt, enriched_history, tier, system_prompt_override
                        )
                        retry_result = await active_llm.run_tools(
                            system=retry_sys,
                            messages=retry_msgs,
                            tools=[t for t in active_tools if is_side_effect_free(t["name"])],
                            executor=self._execute_tool,
                            spec=retry_spec,
                            max_iterations=5,
                            on_usage=usage_sink,
                        )
                        response_text = retry_result.text
                        logger.info("QA retry completed.")
                except Exception as e:
                    logger.debug("QA verification skipped: %s", e)

        return response_text, tool_calls

    async def execute_subtask(self, subtask_description: str,
                              prior_context: str = "",
                              conversation_history: list[dict] | None = None,
                              tier: str = "brain",
                              tools: list[dict] | None = None,
                              system_prompt_override: str | None = None) -> str:
        if not self.llm:
            raise RuntimeError("LLM provider is not initialized.")

        if prior_context:
            prompt = (
                f"You are executing one step of a multi-step plan.\n"
                f"Results from previous steps:\n{prior_context}\n\n"
                f"Now execute this step:\n{subtask_description}\n\n"
                f"Focus on completing THIS step. Use prior results as needed. Be concise."
            )
        else:
            prompt = subtask_description

        logger.info("Subtask executing: '%s'", subtask_description[:100])
        active_tools = self._tools_for(subtask_description, conversation_history, tools)
        system, messages, spec = self._build_run_args(
            prompt, conversation_history, tier, system_prompt_override
        )

        loop_result = await self.llm.run_tools(
            system=system,
            messages=messages,
            tools=active_tools,
            executor=self._execute_tool,
            spec=spec,
            max_iterations=MAX_TOOL_ITERATIONS,
            on_usage=lambda _u: None,
        )
        tool_calls = loop_result.tool_calls

        if tool_calls:
            logger.info("Subtask completed with %d tool call(s): %s",
                        len(tool_calls), [tc["name"] for tc in tool_calls])

        return loop_result.text

    def _is_simple_lookup(self, tool_calls: list[dict]) -> bool:
        return (len(tool_calls) <= SIMPLE_LOOKUP_MAX_TOOL_CALLS and
                all(is_side_effect_free(tc["name"]) for tc in tool_calls))

    async def _execute_tool(self, tool_name: str, tool_input: dict) -> str:
        if tool_name not in self.tool_registry:
            return f"Unknown tool: {tool_name}."

        circuit_key = f"circuit:{tool_name}"
        circuit = getattr(self, "_circuits", {}).get(circuit_key)
        if circuit is None:
            if not hasattr(self, "_circuits"):
                self._circuits = {}
            from daner.core.hardening import CircuitBreaker
            circuit = CircuitBreaker()
            self._circuits[circuit_key] = circuit

        if not circuit.allow_request():
            return (f"Tool '{tool_name}' is temporarily disabled due to repeated failures. "
                    f"It will be retried automatically in about {int(circuit.recovery_timeout_s)}s.")

        decision = assess_tool_call(tool_name, tool_input)
        if not decision.allowed:
            record_tool_audit(tool_name, tool_input, allowed=False, success=False,
                              error=decision.reason, trace_id=tool_input.get("trace_id", ""))
            logger.warning("Tool %s blocked: %s", tool_name, decision.reason)
            return f"Tool '{tool_name}' is blocked by policy: {decision.reason}"

        # Replace model-supplied confirmed flag with server-verified value
        if "confirmed" in tool_input:
            tool_input = {**tool_input, "confirmed": self._call_is_confirmed(tool_input)}

        tool_info = self.tool_registry[tool_name]
        tool_fn = tool_info.get("fn")
        if not tool_fn:
            return f"Tool '{tool_name}' has no implementation."

        timeout_s = tool_info.get("timeout", TOOL_TIMEOUT_SECONDS)
        start_time = time.time()

        try:
            self._emit("executing", {"tool": tool_name, "step": f"Running {tool_name}..."})
            if asyncio.iscoroutinefunction(tool_fn):
                result = await asyncio.wait_for(tool_fn(**tool_input), timeout=timeout_s)
            else:
                result = tool_fn(**tool_input)

            duration = time.time() - start_time
            circuit.record_success()
            result_str = str(result)
            if isinstance(result, dict):
                if tool_name == "browser.search_web" and result.get("results"):
                    working_memory.set_search_results(
                        [
                            {"title": r.get("title", ""), "url": r.get("url", "")}
                            for r in result["results"]
                        ],
                        query=str(tool_input.get("query", "")),
                        site="web",
                    )
                elif tool_name == "email.read" and result.get("emails"):
                    working_memory.set_emails(result["emails"])
                else:
                    created = result.get("path") or result.get("saved_path") or result.get("zip_path") or result.get("output_path")
                    if created and result.get("success", True):
                        working_memory.add_created_path(str(created))
            record_tool_audit(tool_name, tool_input, allowed=True, success=True,
                              duration_s=duration, result_preview=result_str,
                              trace_id=tool_input.get("trace_id", ""))
            self._emit("verified", {"tool": tool_name, "result": result_str, "duration": duration})
            return result_str

        except asyncio.TimeoutError:
            duration = time.time() - start_time
            circuit.record_failure()
            error_msg = f"Timed out after {timeout_s:.0f}s"
            record_tool_audit(tool_name, tool_input, allowed=True, success=False,
                              duration_s=duration, error=error_msg,
                              trace_id=tool_input.get("trace_id", ""))
            self._emit("error", {"tool": tool_name, "error": error_msg})
            return f"Tool '{tool_name}' timed out after {timeout_s:.0f} seconds."

        except Exception as e:
            duration = time.time() - start_time
            circuit.record_failure()
            error_msg = str(e)
            record_tool_audit(tool_name, tool_input, allowed=True, success=False,
                              duration_s=duration, error=error_msg,
                              trace_id=tool_input.get("trace_id", ""))
            logger.error("Tool execution error (%s): %s", tool_name, error_msg)
            self._emit("error", {"tool": tool_name, "error": error_msg})
            return f"Tool '{tool_name}' error: {error_msg}"

    def _call_is_confirmed(self, tool_input: dict) -> bool:
        from daner.security.approvals import is_confirmed
        if is_confirmed():
            return True
        return bool(tool_input.get("confirmed", False))
