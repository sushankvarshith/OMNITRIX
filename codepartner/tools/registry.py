"""
OpenCode-compatible Tool Registry with backend-enforced mode permissions and workspace path isolation.
"""
from __future__ import annotations

import asyncio
import json
import re
import time
from pathlib import Path
from typing import Any

import httpx

from codepartner.sandbox.runner import run_workspace_command
from codepartner.security import check_command_safety, redact_secrets, resolve_workspace_path
from codepartner.services.git_ops import git_commit, git_diff, git_status_and_branches

READ_ONLY_TOOLS = {
    "list_files",
    "read_file",
    "glob_files",
    "grep_search",
    "inspect_dependencies",
    "git_status",
    "git_diff",
    "fetch_docs",
}
MUTATING_TOOLS = {"write_file", "edit_file", "delete_file", "create_dir", "run_command", "run_tests", "git_commit"}

MODE_ALLOWED_TOOLS: dict[str, set[str]] = {
    "ask": {"list_files", "read_file", "glob_files", "grep_search", "inspect_dependencies", "git_status", "git_diff"},
    "plan": READ_ONLY_TOOLS,
    "review": READ_ONLY_TOOLS,
    "learn": {"list_files", "read_file", "glob_files", "grep_search", "inspect_dependencies"},
    "debug": READ_ONLY_TOOLS | {"write_file", "edit_file", "run_command", "run_tests"},
    "agent": READ_ONLY_TOOLS | MUTATING_TOOLS,
}


def get_tool_declarations_for_mode(mode: str) -> list[dict[str, Any]]:
    allowed = MODE_ALLOWED_TOOLS.get(mode, MODE_ALLOWED_TOOLS["ask"])
    all_specs: list[dict[str, Any]] = [
        {
            "name": "list_files",
            "description": "List files and folders inside the project workspace (relative directory path, '.' for root).",
            "parameters": {
                "type": "object",
                "properties": {"directory": {"type": "string", "description": "Relative path, e.g. '.' or 'src'."}},
            },
        },
        {
            "name": "read_file",
            "description": "Read file contents with optional 1-indexed start_line and end_line.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string"},
                    "start_line": {"type": "integer"},
                    "end_line": {"type": "integer"},
                },
                "required": ["path"],
            },
        },
        {
            "name": "write_file",
            "description": "Create or overwrite a file in the project workspace.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string"},
                    "content": {"type": "string"},
                },
                "required": ["path", "content"],
            },
        },
        {
            "name": "edit_file",
            "description": "Replace exact target text inside an existing workspace file.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string"},
                    "target": {"type": "string"},
                    "replacement": {"type": "string"},
                },
                "required": ["path", "target", "replacement"],
            },
        },
        {
            "name": "create_dir",
            "description": "Create a directory in the workspace.",
            "parameters": {
                "type": "object",
                "properties": {"path": {"type": "string"}},
                "required": ["path"],
            },
        },
        {
            "name": "delete_file",
            "description": "Delete a file in the workspace (may require user approval if protected).",
            "parameters": {
                "type": "object",
                "properties": {"path": {"type": "string"}},
                "required": ["path"],
            },
        },
        {
            "name": "glob_files",
            "description": "Find files matching a glob pattern like '**/*.py' or 'src/**/*.tsx'.",
            "parameters": {
                "type": "object",
                "properties": {"pattern": {"type": "string"}},
                "required": ["pattern"],
            },
        },
        {
            "name": "grep_search",
            "description": "Search text or regex across project workspace files.",
            "parameters": {
                "type": "object",
                "properties": {"pattern": {"type": "string"}},
                "required": ["pattern"],
            },
        },
        {
            "name": "inspect_dependencies",
            "description": "Inspect package.json, requirements.txt, pyproject.toml, or pom.xml.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "name": "run_command",
            "description": "Run a shell/build/install/script command inside the isolated workspace directory.",
            "parameters": {
                "type": "object",
                "properties": {"command": {"type": "string"}},
                "required": ["command"],
            },
        },
        {
            "name": "run_tests",
            "description": "Run test suite or validation command in the workspace.",
            "parameters": {
                "type": "object",
                "properties": {"command": {"type": "string", "description": "Optional test command (e.g. pytest, npm test)."}},
            },
        },
        {
            "name": "git_status",
            "description": "Inspect git branch and modified file status.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "name": "git_diff",
            "description": "Inspect current git diff.",
            "parameters": {"type": "object", "properties": {}},
        },
        {
            "name": "git_commit",
            "description": "Stage workspace changes and create a local git commit.",
            "parameters": {
                "type": "object",
                "properties": {"message": {"type": "string"}},
                "required": ["message"],
            },
        },
        {
            "name": "fetch_docs",
            "description": "Fetch public HTTP documentation page text (read-only, max 8KB).",
            "parameters": {
                "type": "object",
                "properties": {"url": {"type": "string"}},
                "required": ["url"],
            },
        },
    ]
    return [spec for spec in all_specs if spec["name"] in allowed]


def tool_requires_approval(tool_name: str, args: dict[str, Any], permission_policy: str) -> tuple[bool, str]:
    if permission_policy == "read_only" and tool_name in MUTATING_TOOLS:
        return True, f"Read-only policy active: approve '{tool_name}'?"
    if tool_name == "delete_file":
        return True, f"Approve deleting workspace file '{args.get('path', '')}'?"
    if tool_name == "run_command":
        cmd = str(args.get("command") or "")
        pol, reason = check_command_safety(cmd)
        if pol == "ask":
            return True, reason
        if permission_policy == "ask_all":
            return True, f"Approve running command: {cmd[:120]}"
    return False, ""


async def execute_tool(
    *,
    tool_name: str,
    args: dict[str, Any],
    mode: str,
    workspace_dir: Path,
    session_id: str,
    cancel_event: asyncio.Event | None = None,
) -> dict[str, Any]:
    t0 = time.monotonic()
    allowed = MODE_ALLOWED_TOOLS.get(mode, MODE_ALLOWED_TOOLS["ask"])
    if tool_name not in allowed:
        return {
            "ok": False,
            "tool": tool_name,
            "output": "",
            "error": f"Tool '{tool_name}' is blocked in '{mode}' mode (backend permission enforcement).",
            "duration_ms": 0,
        }

    try:
        if tool_name == "list_files":
            rel = str(args.get("directory") or ".")
            target = resolve_workspace_path(workspace_dir, rel, allow_root=True)
            if not target.exists() or not target.is_dir():
                return {"ok": False, "tool": tool_name, "output": "", "error": f"Directory not found: {rel}", "duration_ms": 0}
            entries = []
            for p in sorted(target.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower())):
                if p.name in {"node_modules", ".git", "__pycache__", ".venv"} or p.name.startswith(".env"):
                    continue
                entries.append(f"{'[DIR] ' if p.is_dir() else ''}{p.relative_to(workspace_dir).as_posix()}")
            return {"ok": True, "tool": tool_name, "output": "\n".join(entries[:200]) or "(empty directory)", "error": "", "duration_ms": int((time.monotonic() - t0) * 1000)}

        if tool_name == "read_file":
            p = resolve_workspace_path(workspace_dir, str(args.get("path") or ""))
            if not p.exists() or not p.is_file():
                return {"ok": False, "tool": tool_name, "output": "", "error": f"File not found: {args.get('path')}", "duration_ms": 0}
            lines = p.read_text(encoding="utf-8", errors="ignore").splitlines()
            start = max(1, int(args.get("start_line") or 1))
            end = min(len(lines), int(args.get("end_line") or min(len(lines), start + 249)))
            numbered = [f"{i}: {lines[i - 1]}" for i in range(start, end + 1)]
            return {"ok": True, "tool": tool_name, "output": "\n".join(numbered), "error": "", "duration_ms": int((time.monotonic() - t0) * 1000)}

        if tool_name == "write_file":
            p = resolve_workspace_path(workspace_dir, str(args.get("path") or ""))
            content = str(args.get("content") or "")
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(content, encoding="utf-8")
            return {"ok": True, "tool": tool_name, "output": f"Wrote {len(content)} bytes to {p.relative_to(workspace_dir).as_posix()}", "error": "", "duration_ms": int((time.monotonic() - t0) * 1000)}

        if tool_name == "edit_file":
            p = resolve_workspace_path(workspace_dir, str(args.get("path") or ""))
            if not p.exists():
                return {"ok": False, "tool": tool_name, "output": "", "error": "Target file does not exist.", "duration_ms": 0}
            raw = p.read_text(encoding="utf-8", errors="ignore")
            target_str = str(args.get("target") or "")
            repl = str(args.get("replacement") or "")
            if not target_str or target_str not in raw:
                return {"ok": False, "tool": tool_name, "output": "", "error": "Target snippet not found verbatim in file.", "duration_ms": 0}
            p.write_text(raw.replace(target_str, repl, 1), encoding="utf-8")
            return {"ok": True, "tool": tool_name, "output": f"Edited {p.relative_to(workspace_dir).as_posix()}", "error": "", "duration_ms": int((time.monotonic() - t0) * 1000)}

        if tool_name == "create_dir":
            p = resolve_workspace_path(workspace_dir, str(args.get("path") or ""))
            p.mkdir(parents=True, exist_ok=True)
            return {"ok": True, "tool": tool_name, "output": f"Created directory {p.relative_to(workspace_dir).as_posix()}", "error": "", "duration_ms": int((time.monotonic() - t0) * 1000)}

        if tool_name == "delete_file":
            p = resolve_workspace_path(workspace_dir, str(args.get("path") or ""))
            if not p.exists():
                return {"ok": False, "tool": tool_name, "output": "", "error": "File does not exist.", "duration_ms": 0}
            p.unlink()
            return {"ok": True, "tool": tool_name, "output": f"Deleted {p.relative_to(workspace_dir).as_posix()}", "error": "", "duration_ms": int((time.monotonic() - t0) * 1000)}

        if tool_name == "glob_files":
            pat = str(args.get("pattern") or "**/*")
            matches = []
            for p in sorted(workspace_dir.glob(pat)):
                if p.is_file() and not any(part in {"node_modules", ".git", "__pycache__"} for part in p.relative_to(workspace_dir).parts):
                    matches.append(p.relative_to(workspace_dir).as_posix())
                    if len(matches) >= 120:
                        break
            return {"ok": True, "tool": tool_name, "output": "\n".join(matches) or "No matching files.", "error": "", "duration_ms": int((time.monotonic() - t0) * 1000)}

        if tool_name == "grep_search":
            pat_str = str(args.get("pattern") or "")
            regex = re.compile(pat_str, re.I)
            hits = []
            for p in sorted(workspace_dir.rglob("*")):
                if not p.is_file():
                    continue
                if any(part in {"node_modules", ".git", "__pycache__", ".venv"} for part in p.relative_to(workspace_dir).parts) or p.name.startswith(".env"):
                    continue
                try:
                    for idx, line in enumerate(p.read_text(encoding="utf-8", errors="ignore").splitlines(), start=1):
                        if regex.search(line):
                            hits.append(f"{p.relative_to(workspace_dir).as_posix()}:{idx}: {line[:180]}")
                            if len(hits) >= 80:
                                break
                except OSError:
                    continue
                if len(hits) >= 80:
                    break
            return {"ok": True, "tool": tool_name, "output": "\n".join(hits) or "No matches found.", "error": "", "duration_ms": int((time.monotonic() - t0) * 1000)}

        if tool_name == "inspect_dependencies":
            found: list[str] = []
            for name in ("package.json", "requirements.txt", "pyproject.toml", "pom.xml"):
                f = workspace_dir / name
                if f.exists():
                    found.append(f"=== {name} ===\n{f.read_text(encoding='utf-8', errors='ignore')[:4000]}")
            return {"ok": True, "tool": tool_name, "output": "\n\n".join(found) or "No manifest files detected.", "error": "", "duration_ms": int((time.monotonic() - t0) * 1000)}

        if tool_name == "run_command":
            res = await run_workspace_command(
                workspace_dir=workspace_dir,
                command=str(args.get("command") or ""),
                session_key=session_id,
                timeout_sec=60,
                cancel_event=cancel_event,
            )
            combined = (res["stdout"] + ("\n[stderr]\n" + res["stderr"] if res["stderr"] else "")).strip()
            return {"ok": res["ok"], "tool": tool_name, "output": combined or f"(exit {res['exit_code']})", "error": "" if res["ok"] else (res["stderr"] or f"Exit code {res['exit_code']}"), "duration_ms": res["duration_ms"]}

        if tool_name == "run_tests":
            cmd = str(args.get("command") or "").strip()
            if not cmd:
                if (workspace_dir / "package.json").exists():
                    cmd = "npm test"
                elif any(workspace_dir.rglob("test_*.py")):
                    cmd = "pytest -q"
                else:
                    return {"ok": False, "tool": tool_name, "output": "", "error": "Specify a test command (no default package.json test or test_*.py found).", "duration_ms": 0}
            res = await run_workspace_command(
                workspace_dir=workspace_dir,
                command=cmd,
                session_key=session_id,
                timeout_sec=60,
                cancel_event=cancel_event,
            )
            combined = (res["stdout"] + ("\n[stderr]\n" + res["stderr"] if res["stderr"] else "")).strip()
            return {"ok": res["ok"], "tool": tool_name, "output": combined or f"(exit {res['exit_code']})", "error": "" if res["ok"] else (res["stderr"] or f"Tests exited {res['exit_code']}"), "duration_ms": res["duration_ms"]}

        if tool_name == "git_status":
            st = await git_status_and_branches(workspace_dir)
            return {"ok": True, "tool": tool_name, "output": json.dumps(st, indent=2), "error": "", "duration_ms": int((time.monotonic() - t0) * 1000)}

        if tool_name == "git_diff":
            df = await git_diff(workspace_dir)
            return {"ok": df["ok"], "tool": tool_name, "output": df.get("diff") or "(no diff)", "error": df.get("error", ""), "duration_ms": int((time.monotonic() - t0) * 1000)}

        if tool_name == "git_commit":
            res = await git_commit(workspace_dir, str(args.get("message") or "Update via CODEPARTNER"))
            return {"ok": res["ok"], "tool": tool_name, "output": res["stdout"] or "Committed.", "error": res["stderr"], "duration_ms": int((time.monotonic() - t0) * 1000)}

        if tool_name == "fetch_docs":
            url = str(args.get("url") or "").strip()
            if not url.startswith("https://") or any(h in url.lower() for h in ("127.0.0.1", "localhost", "169.254.", "10.", "192.168.")):
                return {"ok": False, "tool": tool_name, "output": "", "error": "Only public HTTPS URLs are permitted.", "duration_ms": 0}
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
                r = await client.get(url, headers={"User-Agent": "OMNITRIX-CODEPARTNER-Docs/1.0"})
                txt = re.sub(r"<[^>]+>", " ", r.text)
                txt = redact_secrets(" ".join(txt.split())[:8000])
                return {"ok": r.status_code < 400, "tool": tool_name, "output": txt, "error": "" if r.status_code < 400 else f"HTTP {r.status_code}", "duration_ms": int((time.monotonic() - t0) * 1000)}

        return {"ok": False, "tool": tool_name, "output": "", "error": f"Unknown tool: {tool_name}", "duration_ms": 0}
    except PermissionError as pe:
        return {"ok": False, "tool": tool_name, "output": "", "error": str(pe), "duration_ms": int((time.monotonic() - t0) * 1000)}
    except Exception as e:
        return {"ok": False, "tool": tool_name, "output": "", "error": redact_secrets(str(e)), "duration_ms": int((time.monotonic() - t0) * 1000)}
