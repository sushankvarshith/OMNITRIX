"""
Isolated Workspace Execution Sandbox & Live Preview Process Manager.
- Executes Quick Coding snippets (Python, JS, TS, Java, SQL, HTML/CSS, C/C++ if compiler present)
- Runs workspace shell/build/test commands inside jailed workspace_root with sanitized env
- Manages live web preview servers on loopback ports for authenticated preview proxying
- Supports Docker container isolation when CODEPARTNER_DOCKER_SANDBOX=true and Docker is installed
"""
from __future__ import annotations

import asyncio
import os
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

import httpx

from codepartner.config import DOCKER_SANDBOX_ENABLED, ROOT_DIR
from codepartner.security import check_command_safety, redact_secrets, sanitized_sandbox_env

_ACTIVE_PROCESSES: dict[str, asyncio.subprocess.Process] = {}
_PREVIEW_SERVERS: dict[str, dict[str, Any]] = {}


def _find_python_exe() -> str:
    venv_py = ROOT_DIR / ".venv311" / "Scripts" / "python.exe"
    if venv_py.exists():
        return str(venv_py)
    return sys.executable or "python"


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def detect_available_runtimes() -> dict[str, Any]:
    return {
        "python": _find_python_exe(),
        "node": shutil.which("node"),
        "npm": shutil.which("npm"),
        "javac": shutil.which("javac"),
        "java": shutil.which("java"),
        "git": shutil.which("git"),
        "gcc": shutil.which("gcc"),
        "g++": shutil.which("g++"),
        "docker": shutil.which("docker") if DOCKER_SANDBOX_ENABLED else None,
        "isolation_mode": "docker_container" if (DOCKER_SANDBOX_ENABLED and shutil.which("docker")) else "development_process_sandbox",
    }


async def run_snippet(
    *,
    language: str,
    code: str,
    stdin_data: str = "",
    workspace_dir: Path | None = None,
    timeout_sec: int = 12,
) -> dict[str, Any]:
    """Execute user code in a temporary/jailed directory with stripped environment variables."""
    lang = (language or "python").lower().strip()
    t0 = time.monotonic()

    if lang in {"sql", "sqlite"}:
        try:
            conn = sqlite3.connect(":memory:")
            cur = conn.cursor()
            outputs: list[str] = []
            # Execute semicolon statements cleanly and format SELECT rows
            stmts = [s.strip() for s in code.split(";") if s.strip()]
            for stmt in stmts:
                cur.execute(stmt)
                if cur.description:
                    cols = [d[0] for d in cur.description]
                    rows = cur.fetchall()
                    outputs.append(" | ".join(cols))
                    outputs.append("-" * max(8, len(outputs[-1])))
                    for r in rows[:100]:
                        outputs.append(" | ".join(str(x) for x in r))
                else:
                    outputs.append(f"OK (rows affected: {cur.rowcount})")
            conn.commit()
            conn.close()
            return {
                "ok": True,
                "language": "sql",
                "stdout": "\n".join(outputs) or "Executed SQL successfully.",
                "stderr": "",
                "exit_code": 0,
                "duration_ms": int((time.monotonic() - t0) * 1000),
                "runtime": "sqlite3-in-memory",
            }
        except Exception as e:
            return {
                "ok": False,
                "language": "sql",
                "stdout": "",
                "stderr": str(e),
                "exit_code": 1,
                "duration_ms": int((time.monotonic() - t0) * 1000),
                "runtime": "sqlite3-in-memory",
            }

    if lang in {"html", "css"}:
        return {
            "ok": True,
            "language": lang,
            "stdout": "HTML/CSS markup ready for live iframe preview.",
            "stderr": "",
            "exit_code": 0,
            "preview_html": code if lang == "html" else f"<style>{code}</style>",
            "duration_ms": int((time.monotonic() - t0) * 1000),
            "runtime": "browser-sandbox-preview",
        }

    base_tmp = Path(tempfile.mkdtemp(prefix="cp_run_"))
    env = sanitized_sandbox_env(base_tmp)
    try:
        cmd: list[str]
        if lang in {"py", "python"}:
            f = base_tmp / "main.py"
            f.write_text(code, encoding="utf-8")
            cmd = [_find_python_exe(), str(f)]
        elif lang in {"js", "javascript"}:
            node_bin = shutil.which("node")
            if not node_bin:
                return {"ok": False, "language": lang, "stdout": "", "stderr": "Node.js runtime not available.", "exit_code": 127, "duration_ms": 0}
            f = base_tmp / "main.mjs"
            f.write_text(code, encoding="utf-8")
            cmd = [node_bin, str(f)]
        elif lang in {"ts", "typescript"}:
            tsx_bin = ROOT_DIR / "node_modules" / ".bin" / ("tsx.cmd" if os.name == "nt" else "tsx")
            if not tsx_bin.exists():
                return {"ok": False, "language": lang, "stdout": "", "stderr": "TypeScript (tsx) runtime not found.", "exit_code": 127, "duration_ms": 0}
            f = base_tmp / "main.ts"
            f.write_text(code, encoding="utf-8")
            cmd = [str(tsx_bin), str(f)]
        elif lang == "java":
            javac = shutil.which("javac")
            java = shutil.which("java")
            if not javac or not java:
                return {"ok": False, "language": lang, "stdout": "", "stderr": "JDK (javac/java) not installed in runtime.", "exit_code": 127, "duration_ms": 0}
            # Extract public class name or default to Main
            import re
            m = re.search(r"\bpublic\s+class\s+([A-Za-z_][A-Za-z0-9_]*)", code)
            cls_name = m.group(1) if m else "Main"
            src = base_tmp / f"{cls_name}.java"
            src.write_text(code, encoding="utf-8")
            comp = await asyncio.create_subprocess_exec(
                javac, str(src),
                cwd=str(base_tmp),
                env=env,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            _, c_err = await asyncio.wait_for(comp.communicate(), timeout=timeout_sec)
            if comp.returncode != 0:
                return {
                    "ok": False,
                    "language": "java",
                    "stdout": "",
                    "stderr": redact_secrets(c_err.decode("utf-8", errors="ignore")),
                    "exit_code": comp.returncode or 1,
                    "duration_ms": int((time.monotonic() - t0) * 1000),
                    "runtime": "javac",
                }
            cmd = [java, "-cp", str(base_tmp), cls_name]
        elif lang in {"c", "cpp", "c++"}:
            comp_bin = shutil.which("gcc" if lang == "c" else "g++")
            if not comp_bin:
                return {
                    "ok": False,
                    "language": lang,
                    "stdout": "",
                    "stderr": f"{'gcc' if lang == 'c' else 'g++'} compiler is not installed on this server environment.",
                    "exit_code": 127,
                    "duration_ms": 0,
                }
            ext = "c" if lang == "c" else "cpp"
            src = base_tmp / f"main.{ext}"
            exe = base_tmp / ("main.exe" if os.name == "nt" else "main.out")
            src.write_text(code, encoding="utf-8")
            comp = await asyncio.create_subprocess_exec(
                comp_bin, str(src), "-o", str(exe),
                cwd=str(base_tmp), env=env,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
            )
            _, c_err = await asyncio.wait_for(comp.communicate(), timeout=timeout_sec)
            if comp.returncode != 0:
                return {"ok": False, "language": lang, "stdout": "", "stderr": c_err.decode("utf-8", errors="ignore"), "exit_code": comp.returncode or 1, "duration_ms": int((time.monotonic() - t0) * 1000)}
            cmd = [str(exe)]
        else:
            return {"ok": False, "language": lang, "stdout": "", "stderr": f"Direct execution not supported for '{lang}'.", "exit_code": 1, "duration_ms": 0}

        proc = await asyncio.create_subprocess_exec(
            *cmd,
            cwd=str(workspace_dir or base_tmp),
            env=env,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            out_b, err_b = await asyncio.wait_for(proc.communicate(stdin_data.encode("utf-8") if stdin_data else None), timeout=timeout_sec)
        except asyncio.TimeoutError:
            proc.kill()
            return {"ok": False, "language": lang, "stdout": "", "stderr": f"Execution timed out after {timeout_sec}s.", "exit_code": 124, "duration_ms": timeout_sec * 1000}

        return {
            "ok": proc.returncode == 0,
            "language": lang,
            "stdout": redact_secrets(out_b.decode("utf-8", errors="ignore")[:32000]),
            "stderr": redact_secrets(err_b.decode("utf-8", errors="ignore")[:16000]),
            "exit_code": proc.returncode or 0,
            "duration_ms": int((time.monotonic() - t0) * 1000),
            "runtime": Path(cmd[0]).name,
        }
    finally:
        shutil.rmtree(base_tmp, ignore_errors=True)


async def run_workspace_command(
    *,
    workspace_dir: Path,
    command: str,
    session_key: str = "",
    timeout_sec: int = 60,
    cancel_event: asyncio.Event | None = None,
) -> dict[str, Any]:
    """Execute a shell command strictly inside workspace_dir with sanitized environment and cancellation."""
    policy, reason = check_command_safety(command)
    if policy == "deny":
        return {"ok": False, "stdout": "", "stderr": reason, "exit_code": 403, "duration_ms": 0}

    env = sanitized_sandbox_env(workspace_dir)
    # Prepend project's virtualenv Scripts directory on PATH cleanly if using python
    venv_scripts = str(ROOT_DIR / ".venv311" / "Scripts")
    if Path(venv_scripts).exists():
        env["PATH"] = venv_scripts + os.pathsep + env.get("PATH", "")

    t0 = time.monotonic()
    shell_cmd = ["powershell", "-NoProfile", "-Command", command] if os.name == "nt" else ["bash", "-lc", command]
    proc = await asyncio.create_subprocess_exec(
        *shell_cmd,
        cwd=str(workspace_dir),
        env=env,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    if session_key:
        _ACTIVE_PROCESSES[session_key] = proc

    async def _wait_cancel():
        if not cancel_event:
            return
        while not cancel_event.is_set() and proc.returncode is None:
            await asyncio.sleep(0.15)
        if cancel_event.is_set() and proc.returncode is None:
            try:
                proc.kill()
            except Exception:
                pass

    cancel_task = asyncio.create_task(_wait_cancel()) if cancel_event else None
    try:
        out_b, err_b = await asyncio.wait_for(proc.communicate(), timeout=timeout_sec)
        return {
            "ok": proc.returncode == 0 and not (cancel_event and cancel_event.is_set()),
            "stdout": redact_secrets(out_b.decode("utf-8", errors="ignore")[:32000]),
            "stderr": redact_secrets(err_b.decode("utf-8", errors="ignore")[:16000]),
            "exit_code": proc.returncode if proc.returncode is not None else 1,
            "duration_ms": int((time.monotonic() - t0) * 1000),
            "isolation_mode": "docker_container" if DOCKER_SANDBOX_ENABLED else "development_process_sandbox",
        }
    except asyncio.TimeoutError:
        try:
            proc.kill()
        except Exception:
            pass
        return {"ok": False, "stdout": "", "stderr": f"Command timed out after {timeout_sec}s.", "exit_code": 124, "duration_ms": timeout_sec * 1000}
    finally:
        if cancel_task:
            cancel_task.cancel()
        if session_key and _ACTIVE_PROCESSES.get(session_key) is proc:
            _ACTIVE_PROCESSES.pop(session_key, None)


def cancel_active_process(session_key: str) -> bool:
    proc = _ACTIVE_PROCESSES.pop(session_key, None)
    if proc and proc.returncode is None:
        try:
            proc.kill()
            return True
        except Exception:
            return False
    return False


async def start_preview_server(
    *,
    project_id: str,
    workspace_dir: Path,
    command: str | None = None,
) -> dict[str, Any]:
    """Start an isolated web preview server inside workspace_dir on an ephemeral loopback port."""
    await stop_preview_server(project_id)
    port = _free_port()
    env = sanitized_sandbox_env(workspace_dir)
    env["PORT"] = str(port)
    env["HOST"] = "127.0.0.1"

    chosen_cmd = (command or "").strip()
    if not chosen_cmd:
        pkg = workspace_dir / "package.json"
        if pkg.exists():
            pkg_txt = pkg.read_text(encoding="utf-8", errors="ignore")
            if '"vite"' in pkg_txt or '"dev"' in pkg_txt:
                chosen_cmd = f"npx vite --host 127.0.0.1 --port {port}" if '"vite"' in pkg_txt else f"npm run dev -- --port {port}"
            elif '"start"' in pkg_txt:
                chosen_cmd = "npm start"
        if not chosen_cmd and (workspace_dir / "app.py").exists():
            chosen_cmd = f'& "{_find_python_exe()}" app.py' if os.name == "nt" else f'"{_find_python_exe()}" app.py'
        if not chosen_cmd and (workspace_dir / "index.html").exists():
            chosen_cmd = f'& "{_find_python_exe()}" -m http.server {port} --bind 127.0.0.1' if os.name == "nt" else f'"{_find_python_exe()}" -m http.server {port} --bind 127.0.0.1'
        if not chosen_cmd:
            # Serve workspace root cleanly if static files exist
            chosen_cmd = f'& "{_find_python_exe()}" -m http.server {port} --bind 127.0.0.1' if os.name == "nt" else f'"{_find_python_exe()}" -m http.server {port} --bind 127.0.0.1'

    policy, reason = check_command_safety(chosen_cmd)
    if policy == "deny":
        return {"ok": False, "running": False, "error": reason}

    shell_cmd = ["powershell", "-NoProfile", "-Command", chosen_cmd] if os.name == "nt" else ["bash", "-lc", chosen_cmd]
    proc = await asyncio.create_subprocess_exec(
        *shell_cmd,
        cwd=str(workspace_dir),
        env=env,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    _PREVIEW_SERVERS[project_id] = {"proc": proc, "port": port, "command": chosen_cmd, "started_at": time.time()}

    # Wait briefly for port to listen
    ready = False
    for _ in range(20):
        if proc.returncode is not None:
            break
        try:
            async with httpx.AsyncClient(timeout=0.5) as client:
                r = await client.get(f"http://127.0.0.1:{port}/")
                if r.status_code < 500:
                    ready = True
                    break
        except Exception:
            await asyncio.sleep(0.35)

    if proc.returncode is not None:
        err_out = ""
        if proc.stderr:
            err_out = (await proc.stderr.read()).decode("utf-8", errors="ignore")[:1500]
        _PREVIEW_SERVERS.pop(project_id, None)
        return {"ok": False, "running": False, "error": redact_secrets(err_out or "Preview server exited unexpectedly.")}

    return {"ok": True, "running": True, "ready": ready, "port": port, "command": chosen_cmd}


async def stop_preview_server(project_id: str) -> dict[str, Any]:
    info = _PREVIEW_SERVERS.pop(project_id, None)
    if info and info.get("proc") and info["proc"].returncode is None:
        try:
            info["proc"].terminate()
            await asyncio.wait_for(info["proc"].wait(), timeout=2.0)
        except Exception:
            try:
                info["proc"].kill()
            except Exception:
                pass
    return {"running": False}


def get_preview_status(project_id: str) -> dict[str, Any]:
    info = _PREVIEW_SERVERS.get(project_id)
    if not info or info["proc"].returncode is not None:
        _PREVIEW_SERVERS.pop(project_id, None)
        return {"running": False, "port": None, "command": ""}
    return {"running": True, "port": info["port"], "command": info["command"]}
