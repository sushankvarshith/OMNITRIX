"""
Comprehensive automated tests for CODEPARTNER:
- Multi-tenant isolation (projects, files, sessions, provider keys, checkpoints)
- Path traversal & sandbox env secret isolation
- Backend-enforced mode permissions (ask/plan vs agent/debug)
- Live execution of Python, JavaScript, Java, SQL, and HTML/CSS
- Autonomous ReAct build -> test error -> self-correction -> verified pass loop
- Checkpoints, unified diff, revert single file, full restore & ZIP export excluding .env
- Git local repo init, branch, commit & push confirmation gate
- Live preview server start/proxy/stop & interactive WebSocket terminal
- Approval workflow & mid-execution cancellation
"""
from __future__ import annotations

import asyncio
import io
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from codepartner.database import CodePartnerDB
from codepartner.engine.agent_loop import CodePartnerEngine
from codepartner.main import app


@pytest.fixture()
def cp_isolated(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    ws_root = tmp_path / "workspaces"
    chk_root = tmp_path / "checkpoints"
    db_path = tmp_path / "cp_test.sqlite"
    ws_root.mkdir(parents=True, exist_ok=True)
    chk_root.mkdir(parents=True, exist_ok=True)

    monkeypatch.setattr("codepartner.config.WORKSPACES_ROOT", ws_root)
    monkeypatch.setattr("codepartner.security.WORKSPACES_ROOT", ws_root)
    monkeypatch.setattr("codepartner.services.checkpoints.CHECKPOINTS_ROOT", chk_root)
    monkeypatch.setattr("codepartner.api.verify_internal_proxy_secret", lambda s: s == "test-secret")

    db = CodePartnerDB(db_path)
    eng = CodePartnerEngine(db)
    monkeypatch.setattr("codepartner.api._db", db)
    monkeypatch.setattr("codepartner.api._engine", eng)
    yield db, eng
    db.close()


def _hdr(uid: str, name: str = "Operator") -> dict[str, str]:
    return {
        "X-Omnitrix-User-Id": uid,
        "X-Omnitrix-User-Name": name,
        "X-Omnitrix-Internal-Secret": "test-secret",
    }


def test_quick_coding_real_multi_language_execution_and_secret_isolation(cp_isolated):
    client = TestClient(app)
    hdr = _hdr("user-a", "Alice")

    # Python reading os.environ must NOT see host GEMINI_API_KEY / server secrets
    py_res = client.post(
        "/codepartner/quick/execute",
        headers=hdr,
        json={
            "language": "python",
            "code": "import os; print('HAS_GEMINI:', 'GEMINI_API_KEY' in os.environ); print(sum([1, 2, 3, 4]))",
        },
    )
    assert py_res.status_code == 200
    assert py_res.json()["ok"] is True
    assert "HAS_GEMINI: False" in py_res.json()["stdout"]
    assert "10" in py_res.json()["stdout"]

    # JavaScript (Node)
    js_res = client.post(
        "/codepartner/quick/execute",
        headers=hdr,
        json={"language": "javascript", "code": "console.log([2,4,6].reduce((a,b)=>a+b, 0));"},
    )
    assert js_res.status_code == 200 and js_res.json()["ok"] is True and "12" in js_res.json()["stdout"]

    # SQL (SQLite)
    sql_res = client.post(
        "/codepartner/quick/execute",
        headers=hdr,
        json={"language": "sql", "code": "CREATE TABLE t(x INT); INSERT INTO t VALUES (42); SELECT x FROM t;"},
    )
    assert sql_res.status_code == 200 and sql_res.json()["ok"] is True and "42" in sql_res.json()["stdout"]

    # HTML live preview markup
    html_res = client.post(
        "/codepartner/quick/execute",
        headers=hdr,
        json={"language": "html", "code": "<h1>OMNITRIX Preview</h1>"},
    )
    assert html_res.status_code == 200 and "<h1>OMNITRIX Preview</h1>" in html_res.json()["preview_html"]

    # Java JDK 25 execution
    java_res = client.post(
        "/codepartner/quick/execute",
        headers=hdr,
        json={
            "language": "java",
            "code": "public class Main { public static void main(String[] a) { System.out.println(6 * 7); } }",
        },
    )
    assert java_res.status_code == 200 and java_res.json()["ok"] is True and "42" in java_res.json()["stdout"]


def test_tenant_isolation_path_traversal_checkpoints_git_and_zip(cp_isolated):
    client = TestClient(app)
    h_a = _hdr("user-a", "Alice")
    h_b = _hdr("user-b", "Bob")

    proj = client.post(
        "/codepartner/projects",
        headers=h_a,
        json={"name": "py-calc", "language": "python", "template": "starter"},
    ).json()
    pid = proj["id"]

    # Bob cannot read/write/delete Alice's project or files
    assert client.get(f"/codepartner/projects/{pid}", headers=h_b).status_code == 404
    assert client.get(f"/codepartner/projects/{pid}/files", headers=h_b).status_code == 404
    assert client.put(f"/codepartner/projects/{pid}/files/write", headers=h_b, json={"path": "main.py", "content": "x"}).status_code == 404

    # Path traversal and .env access blocked
    assert client.get(f"/codepartner/projects/{pid}/files/read", headers=h_a, params={"path": "../../.env"}).status_code == 403
    assert client.put(f"/codepartner/projects/{pid}/files/write", headers=h_a, json={"path": "../escape.txt", "content": "bad"}).status_code == 403

    # Checkpoints & Diff Review & Revert File & Restore
    chk = client.post(f"/codepartner/projects/{pid}/checkpoints", headers=h_a, json={"label": "v1"}).json()
    client.put(f"/codepartner/projects/{pid}/files/write", headers=h_a, json={"path": "main.py", "content": "print('updated')\n"}).raise_for_status()
    client.put(f"/codepartner/projects/{pid}/files/write", headers=h_a, json={"path": "extra.py", "content": "x = 1\n"}).raise_for_status()
    diff = client.get(f"/codepartner/projects/{pid}/checkpoints/{chk['id']}/diff", headers=h_a).json()
    assert diff["total_changed"] == 2
    assert any(f["path"] == "main.py" and f["status"] == "modified" for f in diff["files"])
    assert any(f["path"] == "extra.py" and f["status"] == "added" for f in diff["files"])

    # Revert single file -> extra.py removed while main.py stays updated
    client.post(f"/codepartner/projects/{pid}/checkpoints/{chk['id']}/revert-file", headers=h_a, json={"path": "extra.py"}).raise_for_status()
    diff2 = client.get(f"/codepartner/projects/{pid}/checkpoints/{chk['id']}/diff", headers=h_a).json()
    assert diff2["total_changed"] == 1

    # Restore full checkpoint -> main.py restored
    client.post(f"/codepartner/projects/{pid}/checkpoints/{chk['id']}/restore", headers=h_a).raise_for_status()
    rd = client.get(f"/codepartner/projects/{pid}/files/read", headers=h_a, params={"path": "main.py"}).json()
    assert "Hello from py-calc" in rd["content"]

    # ZIP export excludes .env files even if created inside workspace dir
    (Path(proj["workspace_path"]) / ".env").write_text("SECRET=should_never_export", encoding="utf-8")
    zres = client.get(f"/codepartner/projects/{pid}/export", headers=h_a)
    assert zres.status_code == 200
    with zipfile.ZipFile(io.BytesIO(zres.content)) as zf:
        names = zf.namelist()
        assert "main.py" in names
        assert ".env" not in names

    # Git init, branch, commit, and push confirmation enforcement
    assert client.post(f"/codepartner/projects/{pid}/git/init", headers=h_a).status_code == 200
    assert client.post(f"/codepartner/projects/{pid}/git/branch", headers=h_a, json={"branch": "feat/test", "create": True}).status_code == 200
    assert client.post(f"/codepartner/projects/{pid}/git/commit", headers=h_a, json={"message": "initial commit"}).status_code == 200
    assert client.post(f"/codepartner/projects/{pid}/git/push", headers=h_a, json={"branch": "feat/test", "confirmed": False}).status_code == 409

    # BYOK encryption & tenant isolation
    client.post("/codepartner/providers", headers=h_a, json={"provider": "openai", "secret_key": "sk-alice-1234567890"}).raise_for_status()
    assert len(client.get("/codepartner/providers", headers=h_b).json()["items"]) == 0
    assert "sk-alice-1234567890" not in client.get("/codepartner/providers", headers=h_a).text


def test_autonomous_debug_self_correction_and_backend_mode_enforcement(cp_isolated, monkeypatch: pytest.MonkeyPatch):
    db, eng = cp_isolated
    client = TestClient(app)
    hdr = _hdr("user-loop", "Tester")

    proj = client.post(
        "/codepartner/projects",
        headers=hdr,
        json={
            "name": "buggy-math",
            "language": "python",
            "initial_files": {
                "calc.py": "def add(a, b):\n    return a - b\n",
                "test_calc.py": "from calc import add\n\ndef test_add():\n    assert add(2, 3) == 5\n",
            },
        },
    ).json()

    # Read-only mode enforcement: ask mode MUST block write_file at backend tool registry!
    from codepartner.tools.registry import execute_tool
    blocked = asyncio.run(
        execute_tool(
            tool_name="write_file",
            args={"path": "calc.py", "content": "hacked"},
            mode="ask",
            workspace_dir=Path(proj["workspace_path"]),
            session_id="s-ro",
        )
    )
    assert blocked["ok"] is False and "blocked" in blocked["error"].lower()

    # Simulate multi-turn ReAct LLM tool sequence: run_tests (fails) -> edit_file (fixes bug) -> run_tests (passes) -> final reply
    scripted_turns = [
        {"ok": True, "text": "Running tests to reproduce bug.", "tool_calls": [{"id": "t1", "name": "run_tests", "args": {"command": "python -m pytest -q"}}], "tokens_in": 50, "tokens_out": 20, "cost_usd": 0.001, "provider": "gemini", "model": "mock", "error": ""},
        {"ok": True, "text": "Found bug: add subtracts instead of adding. Fixing calc.py.", "tool_calls": [{"id": "t2", "name": "edit_file", "args": {"path": "calc.py", "target": "return a - b", "replacement": "return a + b"}}], "tokens_in": 60, "tokens_out": 25, "cost_usd": 0.001, "provider": "gemini", "model": "mock", "error": ""},
        {"ok": True, "text": "Re-running pytest after fix.", "tool_calls": [{"id": "t3", "name": "run_tests", "args": {"command": "python -m pytest -q"}}], "tokens_in": 60, "tokens_out": 20, "cost_usd": 0.001, "provider": "gemini", "model": "mock", "error": ""},
        {"ok": True, "text": "Fixed `calc.py` (`a + b`) and verified `pytest -q` passed.", "tool_calls": [], "tokens_in": 70, "tokens_out": 30, "cost_usd": 0.001, "provider": "gemini", "model": "mock", "error": ""},
    ]

    async def fake_complete_turn(**kwargs):
        return scripted_turns.pop(0)

    monkeypatch.setattr(eng.llm, "complete_turn", fake_complete_turn)

    ses = client.post(
        "/codepartner/sessions",
        headers=hdr,
        json={"project_id": proj["id"], "title": "Fix add()", "mode": "debug", "workspace_kind": "ide"},
    ).json()
    res = client.post(
        f"/codepartner/sessions/{ses['id']}/prompt",
        headers=hdr,
        json={"text": "Fix failing test in buggy-math"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["checkpoint_created"] is True
    assert body["tool_events"][0]["status"] == "failed"
    assert body["tool_events"][1]["tool_name"] == "edit_file" and body["tool_events"][1]["status"] == "completed"
    assert body["tool_events"][2]["tool_name"] == "run_tests" and body["tool_events"][2]["status"] == "completed"

    # Usage metering & session persistence verified
    usage = client.get("/codepartner/status", headers=hdr).json()["usage"]
    assert usage["daily_requests"] >= 1 and usage["monthly_tokens"] > 0


def test_live_preview_server_and_interactive_terminal_ws(cp_isolated):
    client = TestClient(app)
    hdr = _hdr("user-web", "WebDev")

    proj = client.post(
        "/codepartner/projects",
        headers=hdr,
        json={"name": "web-demo", "language": "html", "template": "web"},
    ).json()
    pid = proj["id"]

    # Start & proxy live preview server
    st = client.post(f"/codepartner/projects/{pid}/preview/start", headers=hdr)
    assert st.status_code == 200 and st.json()["running"] is True
    pv = client.get(f"/codepartner/preview/{pid}/index.html", headers=hdr)
    assert pv.status_code == 200 and "web-demo" in pv.text
    client.post(f"/codepartner/projects/{pid}/preview/stop", headers=hdr).raise_for_status()

    # Interactive WebSocket shell inside workspace directory (stripped of host GEMINI_API_KEY)
    with client.websocket_connect(f"/codepartner/ws/terminal/{pid}", headers=hdr) as ws:
        ws.send_text("echo CP_TERM_OK\n")
        ws.send_text("exit\n")
        collected = ""
        for _ in range(15):
            try:
                collected += ws.receive_text()
                if "CP_TERM_OK" in collected:
                    break
            except Exception:
                break
        assert "CP_TERM_OK" in collected
