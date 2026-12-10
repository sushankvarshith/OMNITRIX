"""
DANER Backend Tests - OMNITRIX Platform
Tests the DANER automation backend core functionality.
"""
import os
import sys
import asyncio

# Add daner to path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from daner.core.planner import TaskPlanner, needs_decomposition_heuristic
from daner.core.verifier import QAVerifier, QAResult
from daner.core.hardening import CircuitBreaker, classify_error, user_friendly_error
from daner.security.permissions import (
    assess_tool_call, get_tool_permission, is_side_effect_free,
    describe_tool_call, record_tool_audit,
)
from daner.security.approvals import is_confirmed, confirmed_scope, register_approval, consume_approval, get_approval
from daner.tools.registry import list_all_tools, get_tool_metadata, get_side_effect_free_tools
from daner.memory.storage import MemoryStore

import tempfile


def test_decomposition_heuristic():
    """Test that simple requests are not decomposed."""
    assert needs_decomposition_heuristic("Hello") == False
    assert needs_decomposition_heuristic("What is the weather?") == False
    assert needs_decomposition_heuristic("Search for X and then email Y") == True


def test_circuit_breaker():
    """Test circuit breaker opens after failures."""
    cb = CircuitBreaker(failure_threshold=3, recovery_timeout_s=1.0)
    assert cb.allow_request() == True
    cb.record_failure()
    cb.record_failure()
    assert cb.allow_request() == True  # Not yet at threshold
    cb.record_failure()
    assert cb.allow_request() == False  # Circuit open
    cb.record_success()
    assert cb.allow_request() == True


def test_error_classification():
    """Test error categorization."""
    assert classify_error(Exception("connection timeout")) == "timeout"
    assert classify_error(Exception("401 unauthorized")) == "auth"
    assert classify_error(Exception("429 rate limit")) == "rate_limit"
    assert classify_error(Exception("network unreachable")) == "network"


def test_user_friendly_error():
    """Test user-friendly error messages."""
    msg = user_friendly_error("auth", "sending email")
    assert "Authentication" in msg or "authentication" in msg.lower()


def test_tool_permissions():
    """Test tool permission assessment."""
    perm = get_tool_permission("email.send")
    assert perm.requires_confirmation == True
    assert perm.risk == "high"

    decision = assess_tool_call("email.send", {"to": "a@b.com", "subject": "test", "body": "hi"})
    assert decision.allowed == False  # Not confirmed

    decision2 = assess_tool_call("browser.read_page", {})
    assert decision2.allowed == True

    assert is_side_effect_free("browser.read_page") == True
    assert is_side_effect_free("email.send") == False


def test_describe_tool_call():
    """Test tool call description redaction."""
    desc = describe_tool_call("email.send", {
        "to": "user@example.com",
        "subject": "Hello",
        "body": "This is a test email with sensitive content",
        "api_key": "secret-123",
    })
    assert "secret-123" not in desc
    assert "[redacted]" in desc


def test_confirmation_scope():
    """Test that confirmed_scope grants approval."""
    assert is_confirmed() == False
    with confirmed_scope():
        assert is_confirmed() == True
    assert is_confirmed() == False


def test_approvals():
    """Test approval registration and consumption."""
    register_approval("task-1", {"approved": True, "tool": "email.send"})
    approval = get_approval("task-1")
    assert approval is not None
    assert approval["approved"] == True

    consumed = consume_approval("task-1")
    assert consumed is not None
    assert consume_approval("task-1") is None  # Already consumed


def test_tool_registry():
    """Test tool registry listing."""
    tools = list_all_tools()
    assert len(tools) > 0

    # Check that browser tools exist
    browser_tools = [t for t in tools if t["tool_id"].startswith("browser.")]
    assert len(browser_tools) > 0

    # Check that desktop tools exist
    desktop_tools = [t for t in tools if t["tool_id"].startswith("desktop.")]
    assert len(desktop_tools) > 0

    # Check tool metadata
    meta = get_tool_metadata("email.send")
    assert meta is not None
    assert meta["risk_level"] == "high"
    assert "confirmed" in meta["input_schema"].get("properties", {})


def test_side_effect_free_tools():
    """Test that read-only tools are side-effect free."""
    free_tools = get_side_effect_free_tools()
    assert "browser.read_page" in free_tools
    assert "desktop.get_system_info" in free_tools
    assert "email.send" not in free_tools


def test_memory_store():
    """Test SQLite memory store."""
    from pathlib import Path
    tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    tmp.close()
    try:
        store = MemoryStore(Path(tmp.name))
        store.add_message("user-1", "user", "Hello DANER")
        store.add_message("user-1", "assistant", "Hello! How can I help?")

        messages = store.get_recent_messages("user-1")
        assert len(messages) == 2
        assert messages[0]["role"] == "user"
        assert messages[0]["content"] == "Hello DANER"

        store.add_fact("user-1", "personal", "name", "Alex", 0.9)
        facts = store.get_facts("user-1")
        assert len(facts) == 1
        assert facts[0]["subject"] == "name"

        search_results = store.search_facts("user-1", "Alex")
        assert len(search_results) == 1

        store.delete_fact("user-1", "name")
        facts_after = store.get_facts("user-1")
        assert len(facts_after) == 0

        stats = store.get_stats("user-1")
        assert stats["facts"]["total_facts"] == 0
    finally:
        # Close all connections by letting the store go out of scope
        import gc
        del store
        gc.collect()
        try:
            os.unlink(tmp.name)
        except PermissionError:
            pass  # File may be locked on Windows, that's OK for tests


def test_qa_verifier():
    """Test QA verifier returns valid result."""
    verifier = QAVerifier()
    # Without LLM, should return conclusive pass
    result = asyncio.run(verifier.verify("test", "result", None))
    assert isinstance(result, QAResult)
    assert result.conclusive == True


def test_provider_factory_and_json_parser():
    """Test build_provider and parse_json_response."""
    from daner.providers import build_provider
    from daner.providers.base import parse_json_response

    for name in ("gemini", "openai", "ollama"):
        prov = build_provider(name)
        assert prov.name == name

    assert parse_json_response('```json\n{"ok": true}\n```') == {"ok": True}
    assert parse_json_response('Here is result: {"verdict": "complex"}') == {"verdict": "complex"}


def test_executor_with_mock_provider():
    """Test AgentExecutor end-to-end with unified tool registry."""
    from daner.core.executor import AgentExecutor
    from daner.providers.base import ToolLoopResult
    from daner.tools.productivity import system_health

    class MockLLM:
        async def run_tools(self, *, system, messages, tools, executor, spec, max_iterations, on_usage):
            assert len(tools) == 1
            assert tools[0]["name"] == "system.health"
            res = await executor("system.health", {})
            return ToolLoopResult(text=f"Health: {res}", tool_calls=[{"name": "system.health", "result": res}])

    registry = {
        "system.health": {
            "name": "system.health",
            "description": "Get health",
            "input_schema": {"type": "object", "properties": {}},
            "timeout": 5,
            "fn": system_health,
        }
    }
    ex = AgentExecutor(llm=MockLLM(), tool_registry=registry)
    ex._qa_enabled = False
    text, calls = asyncio.run(ex.execute("check health"))
    assert "Health:" in text
    assert len(calls) == 1


def test_file_management_tools():
    """Test file tools: write, read, rename, copy, move, organize, zip, duplicates, search_content."""
    import shutil
    from pathlib import Path
    from daner.tools.files import (
        files_create_directory, files_write_file, files_read_file, files_rename,
        files_copy, files_move, files_organize_by_type, files_compress_zip,
        files_extract_zip, files_find_duplicates, files_search_content,
    )

    base = Path.home() / "daner_test_tmp"
    shutil.rmtree(base, ignore_errors=True)
    try:
        assert files_create_directory(str(base))["success"]
        f1 = base / "hello.txt"
        assert files_write_file(str(f1), "machine learning notes")["success"]
        assert "machine learning" in files_read_file(str(f1))["content"]

        # Rename
        assert files_rename(str(f1), "renamed.txt")["success"]
        f2 = base / "renamed.txt"
        assert f2.exists()

        # Copy -> duplicate detection -> search_content
        f3 = base / "copy.txt"
        assert files_copy(str(f2), str(f3))["success"]
        dups = files_find_duplicates(str(base))
        assert dups["groups_found"] == 1
        assert len(files_search_content(str(base), "machine learning")["matches"]) == 2

        # Zip & extract
        zip_path = base / "archive.zip"
        assert files_compress_zip(str(f2), str(zip_path))["success"]
        ext_dir = base / "extracted"
        assert files_extract_zip(str(zip_path), str(ext_dir))["success"]
        assert (ext_dir / "renamed.txt").exists()

        # Move & organize by type
        sub = base / "inbox"
        files_create_directory(str(sub))
        assert files_move(str(f3), str(sub / "copy.txt"))["success"]
        org = files_organize_by_type(str(sub))
        assert org["success"] and org["moved_count"] == 1
        assert (sub / "Documents" / "copy.txt").exists()
    finally:
        shutil.rmtree(base, ignore_errors=True)


def test_shell_office_and_productivity_tools():
    """Test shell gating/execution, office fallbacks, and productivity SQLite tools."""
    import shutil
    from pathlib import Path
    from daner.tools.shell import shell_run
    from daner.tools.office import office_create_word_doc, office_create_presentation, office_create_spreadsheet
    from daner.tools.productivity import (
        productivity_add_task, productivity_list_tasks,
        productivity_add_reminder, productivity_list_reminders,
        productivity_create_note, productivity_list_notes,
    )

    # Shell requires confirmation
    assert shell_run("echo hi", confirmed=False)["success"] == False
    res = shell_run("python -c \"print(42)\"", confirmed=True)
    assert res["success"] and "42" in res["stdout"]

    # Office tools
    base = Path.home() / "daner_office_tmp"
    shutil.rmtree(base, ignore_errors=True)
    try:
        assert office_create_word_doc(str(base / "proposal.docx"), "Proposal", [{"heading": "Intro", "body": "Hello"}])["success"]
        assert office_create_presentation(str(base / "deck.pptx"), "AI", [{"title": "Slide 1", "bullets": ["Point A"]}])["success"]
        assert office_create_spreadsheet(str(base / "expenses.xlsx"), [["Item", "Cost"], ["Lunch", 120]])["success"]
    finally:
        shutil.rmtree(base, ignore_errors=True)

    # Productivity tools
    assert productivity_add_task("Submit report", "2026-12-10")["success"]
    assert any(t["title"] == "Submit report" for t in productivity_list_tasks()["tasks"])
    assert productivity_add_reminder("Study Java", "20:00")["success"]
    assert any(r["title"] == "Study Java" for r in productivity_list_reminders()["reminders"])
    assert productivity_create_note("CV Notes", "Edges and features")["success"]
    assert any(n["title"] == "CV Notes" for n in productivity_list_notes()["notes"])


def test_all_registered_tools_have_implementations():
    """Ensure every tool in TOOL_METADATA has a backing implementation."""
    from daner.tools.registry import TOOL_METADATA
    from daner.tools.browser import BROWSER_TOOLS
    from daner.tools.desktop import DESKTOP_TOOLS
    from daner.tools.email import EMAIL_TOOLS
    from daner.tools.files import FILE_TOOLS
    from daner.tools.office import OFFICE_TOOLS
    from daner.tools.productivity import PRODUCTIVITY_TOOLS
    from daner.tools.shell import SHELL_TOOLS

    impls = {
        **BROWSER_TOOLS, **DESKTOP_TOOLS, **EMAIL_TOOLS,
        **FILE_TOOLS, **OFFICE_TOOLS, **PRODUCTIVITY_TOOLS, **SHELL_TOOLS,
        "planner.get_status": lambda **kw: {},
    }
    missing = [tid for tid in TOOL_METADATA if tid not in impls]
    assert missing == [], f"Unimplemented tools in TOOL_METADATA: {missing}"


def test_chrome_url_normalization_and_tool_routing():
    """Test main Chrome URL shortcuts and domain tool routing."""
    from daner.tools.desktop import _normalize_url
    from daner.core.executor import AgentExecutor
    from daner.main import UNIFIED_TOOLS

    assert _normalize_url("youtube") == "https://www.youtube.com"
    assert _normalize_url("gmail") == "https://mail.google.com"
    assert _normalize_url("whatsapp") == "https://web.whatsapp.com"
    assert _normalize_url("github.com") == "https://github.com"
    assert "google.com/search?q=" in _normalize_url("python tutorial")

    ex = AgentExecutor(llm=None, tool_registry=UNIFIED_TOOLS)
    yt_tools = ex._tools_for("Open YouTube and play python tutorial", None, None)
    yt_names = {t["name"] for t in yt_tools}
    assert "desktop.open_in_chrome" in yt_names
    assert "desktop.play_youtube" in yt_names
    assert len(yt_tools) < len(UNIFIED_TOOLS)

    # Verify fast-path execution routes "Open YouTube" + follow-up "Search for movies" in same tab
    from daner.tools.desktop import _chrome_session
    called = []
    searched = []
    fake_registry = {
        "desktop.open_in_chrome": {
            "name": "desktop.open_in_chrome",
            "timeout": 5,
            "fn": lambda url, **kw: (called.append(url), _chrome_session.__setitem__("last_site", url)) and {"success": True, "url": url},
        },
        "desktop.chrome_search": {
            "name": "desktop.chrome_search",
            "timeout": 5,
            "fn": lambda query, site=None, **kw: searched.append((query, site)) or {"success": True, "same_tab": True},
        },
    }
    fast_ex = AgentExecutor(llm=object(), tool_registry=fake_registry)
    txt, tcalls = asyncio.run(fast_ex.execute("DANER, open my YouTube"))
    assert called == ["youtube"]
    assert tcalls[0]["name"] == "desktop.open_in_chrome"
    assert "What would you like" in txt

    # Polite conversational prefixes should still hit <100ms fast-path
    txt_pol, tcalls_pol = asyncio.run(fast_ex.execute("Can you open YouTube please?"))
    assert tcalls_pol[0]["name"] == "desktop.open_in_chrome"
    assert "What would you like" in txt_pol

    # Compound voice commands ("open youtube and play a video" / "open youtube and search for movies")
    played = []
    compound_searched = []
    compound_ex = AgentExecutor(llm=object(), tool_registry={
        "desktop.play_youtube": {
            "name": "desktop.play_youtube",
            "timeout": 5,
            "fn": lambda query, **kw: played.append(query) or {"success": True, "query": query},
        },
        "desktop.chrome_search": {
            "name": "desktop.chrome_search",
            "timeout": 5,
            "fn": lambda query, site=None, **kw: compound_searched.append((query, site)) or {"success": True, "query": query, "site": site},
        },
    })
    c_txt1, c_calls1 = asyncio.run(compound_ex.execute("open youtube and play a video"))
    assert c_calls1[0]["name"] == "desktop.play_youtube"
    assert "playing" in c_txt1.lower() and len(played) == 1

    c_txt2, c_calls2 = asyncio.run(compound_ex.execute("open youtube and search for agentic ai tutorials"))
    assert c_calls2[0]["name"] == "desktop.chrome_search"
    assert compound_searched == [("agentic ai tutorials", "youtube")]
    assert "searched" in c_txt2.lower()

    txt2, tcalls2 = asyncio.run(fast_ex.execute("Search for movies"))
    assert searched == [("movies", "youtube")]
    assert tcalls2[0]["name"] == "desktop.chrome_search"
    assert "open tab" in txt2

    # Time & system info fast-paths
    t_txt, _ = asyncio.run(fast_ex.execute("What time is it?"))
    assert "boss" in t_txt.lower()
    sys_ex = AgentExecutor(llm=object(), tool_registry={
        "desktop.get_system_info": {"name": "desktop.get_system_info", "timeout": 5, "fn": lambda **kw: {"info": {"battery_percent": 88, "battery_charging": True, "cpu_percent": 15.2, "memory_available_gb": 8.0, "memory_total_gb": 16.0, "disk_free_gb": 50.0}}}
    })
    s_txt, s_calls = asyncio.run(sys_ex.execute("Check my battery and CPU usage"))
    assert "88%" in s_txt and "15.2%" in s_txt and s_calls[0]["name"] == "desktop.get_system_info"


def test_voice_echo_guard_and_gmail_status():
    """Test background voice echo detection and per-user Gmail status helpers."""
    import time
    from daner.voice.listener import _is_echo
    from daner.tools.email import get_gmail_status

    now = time.time()
    assert _is_echo("Hello boss, how can I help you now", "Hello boss, how can I help you now?", now) is True
    assert _is_echo("how can I help you", "Hello boss, how can I help you now?", now) is True
    assert _is_echo("Open YouTube and search for movies", "Hello boss, how can I help you now?", now) is False

    from daner.voice.listener import BackgroundVoiceListener, _clean_for_speech
    listener = BackgroundVoiceListener()
    listener._running = True
    listener._phase = "transcribing"
    listener._current_command = "open YouTube and play a video"
    assert listener.get_status() == {
        "running": True,
        "phase": "transcribing",
        "current_command": "open YouTube and play a video",
    }
    assert len(_clean_for_speech("word " * 500)) > 1400

    status = get_gmail_status("nonexistent_test_user")
    assert "connected" in status and "mode" in status

    from pathlib import Path
    from daner.tools.desktop import resolve_user_path, _find_chrome_window
    assert resolve_user_path("Desktop/OMNITRIX_Test/hello.py") == (Path.home() / "Desktop" / "OMNITRIX_Test" / "hello.py").resolve()
    # Must never raise pywintypes.error on Windows
    assert _find_chrome_window("youtube") is None or isinstance(_find_chrome_window("youtube"), tuple)

    # Gmail connect fast-path must return clean spoken sentence without raw dict repr
    from daner.core.executor import AgentExecutor
    gmail_ex = AgentExecutor(llm=object(), tool_registry={
        "email.connect": {
            "name": "email.connect",
            "timeout": 5,
            "fn": lambda **kw: {"success": False, "error": "Click 'Connect Gmail' in the DANER panel first."},
        },
        "productivity.add_task": {
            "name": "productivity.add_task",
            "timeout": 5,
            "fn": lambda title, **kw: {"success": True, "title": title},
        },
    })
    g_txt, _ = asyncio.run(gmail_ex.execute("Connect my Gmail"))
    assert "{" not in g_txt and "Connect Gmail" in g_txt
    t_txt, t_calls = asyncio.run(gmail_ex.execute("Add task review DANER benchmarks"))
    assert "review daner benchmarks" in t_txt.lower() and t_calls[0]["name"] == "productivity.add_task"

    # Lazy GeminiProvider preserves configuration check before importing google.genai
    from daner.providers.gemini import GeminiProvider
    gp = GeminiProvider()
    assert isinstance(gp.is_configured(), bool)


def test_daner_v2_evidence_working_memory_router_and_recovery(tmp_path):
    """Test Phase 1 & 2 upgrades: evidence verification, ordinal follow-up, routing, and bounded recovery."""
    from daner.core.verifier import QAVerifier
    from daner.core.executor import AgentExecutor
    from daner.memory.working import working_memory
    from daner.providers.router import ModelRouter
    from daner.providers.base import ToolLoopResult

    # 1. Evidence-based verification against real files on disk
    existing_file = tmp_path / "ok.txt"
    existing_file.write_text("ok", encoding="utf-8")
    missing_file = tmp_path / "missing.txt"
    qa = QAVerifier()

    ev_ok = qa.verify_evidence([{"name": "files.write_file", "result": str({"success": True, "path": str(existing_file)})}])
    assert ev_ok.passed is True and len(ev_ok.verified_items) == 1

    ev_bad = qa.verify_evidence([{"name": "files.write_file", "result": str({"success": True, "path": str(missing_file)})}])
    assert ev_bad.passed is False and any("does not exist" in x for x in ev_bad.failed_items)

    # 2. Working memory ordinal follow-up ("play the second one")
    working_memory.set_search_results(
        [
            {"title": "Java Intro #1", "url": "https://www.youtube.com/watch?v=vid11111111"},
            {"title": "Java Intro #2", "url": "https://www.youtube.com/watch?v=vid22222222"},
        ],
        query="java tutorials",
        site="youtube",
    )
    opened_urls = []
    ord_ex = AgentExecutor(llm=object(), tool_registry={
        "desktop.chrome_navigate_same_tab": {
            "name": "desktop.chrome_navigate_same_tab",
            "timeout": 5,
            "fn": lambda url, **kw: opened_urls.append(url) or {"success": True, "url": url},
        },
    })
    ord_txt, ord_calls = asyncio.run(ord_ex.execute("play the second one"))
    assert opened_urls == ["https://www.youtube.com/watch?v=vid22222222"]
    assert ord_calls[0]["name"] == "desktop.chrome_navigate_same_tab"
    assert "Java Intro #2" in ord_txt

    # 3. Model router tiers
    router = ModelRouter(primary_llm=object())
    assert router.classify("open youtube", fast_matched=True).route_type == "direct_fast"
    assert router.classify("what is gravity?", has_tools=False).route_type == "qa_direct"
    assert router.classify("summarize and analyze multiple research papers step by step", has_tools=True).route_type == "cloud_reasoning"

    # 4. Bounded self-correction on tool failure
    attempts = {"count": 0}
    class RecoveringLLM:
        async def run_tools(self, *, system, messages, tools, executor, spec, max_iterations, on_usage):
            attempts["count"] += 1
            if attempts["count"] == 1:
                r = await executor("files.write_file", {"file_path": str(missing_file), "content": "x"})
                return ToolLoopResult(text="failed first", tool_calls=[{"name": "files.write_file", "result": r}])
            r = await executor("files.write_file", {"file_path": str(existing_file), "content": "recovered"})
            return ToolLoopResult(text="Recovered and saved file.", tool_calls=[{"name": "files.write_file", "result": r}])

    rec_ex = AgentExecutor(llm=RecoveringLLM(), tool_registry={
        "files.write_file": {
            "name": "files.write_file",
            "description": "Write file",
            "input_schema": {"type": "object", "properties": {}},
            "timeout": 5,
            "fn": lambda file_path, content, **kw: (
                {"success": False, "error": "First path failed"}
                if "missing.txt" in file_path
                else {"success": True, "path": str(existing_file)}
            ),
        }
    })
    rec_txt, rec_calls = asyncio.run(rec_ex.execute("write recovery file"))
    assert attempts["count"] == 2
    assert "Recovered" in rec_txt and len(rec_calls) == 2


if __name__ == "__main__":
    test_decomposition_heuristic()
    test_circuit_breaker()
    test_error_classification()
    test_user_friendly_error()
    test_tool_permissions()
    test_describe_tool_call()
    test_confirmation_scope()
    test_approvals()
    test_tool_registry()
    test_side_effect_free_tools()
    test_memory_store()
    test_qa_verifier()
    test_provider_factory_and_json_parser()
    test_executor_with_mock_provider()
    test_file_management_tools()
    test_shell_office_and_productivity_tools()
    test_all_registered_tools_have_implementations()
    test_chrome_url_normalization_and_tool_routing()
    test_voice_echo_guard_and_gmail_status()
    print("All DANER backend tests passed!")
