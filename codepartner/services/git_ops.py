"""
Safe Git & GitHub Repository Operations scoped strictly inside each project's jailed workspace.
Never stores raw GitHub tokens in .git/config or exposes credentials in logs.
"""
from __future__ import annotations

import asyncio
import os
import re
import tempfile
from pathlib import Path
from typing import Any

import httpx

from codepartner.security import redact_secrets, sanitized_sandbox_env

_GITHUB_URL_RE = re.compile(r"^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:\.git)?/?$")


async def _run_git(workspace_dir: Path, args: list[str], *, github_token: str = "", timeout: int = 45) -> dict[str, Any]:
    env = sanitized_sandbox_env(workspace_dir)
    env["GIT_TERMINAL_PROMPT"] = "0"
    askpass_file: Path | None = None
    if github_token:
        # Inject ephemeral askpass helper without touching .git/config on disk
        fd, ap_path = tempfile.mkstemp(prefix="cp_askpass_", suffix=".bat" if os.name == "nt" else ".sh")
        os.close(fd)
        askpass_file = Path(ap_path)
        if os.name == "nt":
            askpass_file.write_text(f"@echo off\r\necho {github_token}\r\n", encoding="utf-8")
        else:
            askpass_file.write_text(f"#!/bin/sh\necho '{github_token}'\n", encoding="utf-8")
            os.chmod(askpass_file, 0o700)
        env["GIT_ASKPASS"] = str(askpass_file)
        env["GIT_USERNAME"] = "x-access-token"

    try:
        proc = await asyncio.create_subprocess_exec(
            "git",
            *args,
            cwd=str(workspace_dir),
            env=env,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        out_b, err_b = await asyncio.wait_for(proc.communicate(), timeout=timeout)
        return {
            "ok": proc.returncode == 0,
            "stdout": redact_secrets(out_b.decode("utf-8", errors="ignore")),
            "stderr": redact_secrets(err_b.decode("utf-8", errors="ignore")),
            "exit_code": proc.returncode or 0,
        }
    except asyncio.TimeoutError:
        return {"ok": False, "stdout": "", "stderr": "Git operation timed out.", "exit_code": 124}
    finally:
        if askpass_file and askpass_file.exists():
            try:
                askpass_file.unlink()
            except OSError:
                pass


def validate_github_clone_url(url: str) -> str:
    clean = (url or "").strip()
    if not _GITHUB_URL_RE.match(clean):
        raise ValueError("Only HTTPS GitHub repository URLs (https://github.com/owner/repo) are permitted.")
    return clean if clean.endswith(".git") else f"{clean.rstrip('/')}.git"


async def clone_github_repo(workspace_dir: Path, repo_url: str, *, branch: str = "", github_token: str = "") -> dict[str, Any]:
    url = validate_github_clone_url(repo_url)
    args = ["clone", "--depth", "1"]
    if branch.strip():
        args.extend(["--branch", branch.strip()])
    args.extend([url, "."])
    res = await _run_git(workspace_dir, args, github_token=github_token, timeout=90)
    if res["ok"]:
        # Ensure .git/config stores token-free HTTPS URL only
        await _run_git(workspace_dir, ["remote", "set-url", "origin", url])
    return res


async def init_git_repo(workspace_dir: Path, branch: str = "main") -> dict[str, Any]:
    if (workspace_dir / ".git").exists():
        return {"ok": True, "stdout": "Git repository already initialized.", "stderr": "", "exit_code": 0}
    res = await _run_git(workspace_dir, ["init", "-b", branch or "main"])
    if not res["ok"]:
        res = await _run_git(workspace_dir, ["init"])
    return res


async def git_status_and_branches(workspace_dir: Path) -> dict[str, Any]:
    if not (workspace_dir / ".git").exists():
        return {"initialized": False, "branch": "", "branches": [], "changes": [], "clean": True}
    br = await _run_git(workspace_dir, ["rev-parse", "--abbrev-ref", "HEAD"])
    st = await _run_git(workspace_dir, ["status", "--porcelain"])
    brs = await _run_git(workspace_dir, ["branch", "--list"])
    changes = []
    for line in st["stdout"].splitlines():
        if len(line) >= 4:
            changes.append({"code": line[:2].strip(), "path": line[3:].strip()})
    branch_list = [b.lstrip("* ").strip() for b in brs["stdout"].splitlines() if b.strip()]
    return {
        "initialized": True,
        "branch": br["stdout"].strip() or "main",
        "branches": branch_list or [br["stdout"].strip() or "main"],
        "changes": changes,
        "clean": len(changes) == 0,
    }


async def git_diff(workspace_dir: Path) -> dict[str, Any]:
    if not (workspace_dir / ".git").exists():
        return {"ok": False, "diff": "", "error": "Not a git repository."}
    res = await _run_git(workspace_dir, ["diff", "HEAD"])
    if not res["ok"] or not res["stdout"].strip():
        res = await _run_git(workspace_dir, ["diff"])
    return {"ok": True, "diff": res["stdout"][:64000]}


async def git_create_or_switch_branch(workspace_dir: Path, branch: str, create: bool = True) -> dict[str, Any]:
    clean = re.sub(r"[^a-zA-Z0-9_./-]", "-", branch.strip())
    if not clean or clean.startswith("-"):
        return {"ok": False, "stderr": "Invalid branch name."}
    await init_git_repo(workspace_dir)
    args = ["checkout", "-b", clean] if create else ["checkout", clean]
    return await _run_git(workspace_dir, args)


async def git_commit(workspace_dir: Path, message: str, *, author_name: str = "OMNITRIX Operator", author_email: str = "operator@omnitrix.local") -> dict[str, Any]:
    await init_git_repo(workspace_dir)
    add_res = await _run_git(workspace_dir, ["add", "-A"])
    if not add_res["ok"]:
        return add_res
    return await _run_git(
        workspace_dir,
        ["-c", f"user.name={author_name}", "-c", f"user.email={author_email}", "commit", "-m", message.strip()[:200] or "Update via CODEPARTNER"],
    )


async def git_pull(workspace_dir: Path, *, branch: str = "", github_token: str = "") -> dict[str, Any]:
    args = ["pull", "origin"]
    if branch.strip():
        args.append(branch.strip())
    return await _run_git(workspace_dir, args, github_token=github_token)


async def git_push(workspace_dir: Path, *, branch: str = "", github_token: str = "") -> dict[str, Any]:
    if not github_token:
        return {"ok": False, "stdout": "", "stderr": "GitHub authentication token required before pushing to remote.", "exit_code": 401}
    args = ["push", "-u", "origin", branch.strip() or "HEAD"]
    return await _run_git(workspace_dir, args, github_token=github_token)


async def create_github_pr(
    *,
    repo_full_name: str,
    title: str,
    body: str,
    head: str,
    base: str = "main",
    github_token: str,
) -> dict[str, Any]:
    if not github_token:
        return {"ok": False, "error": "Connect GitHub before opening a pull request."}
    async with httpx.AsyncClient(timeout=15.0) as client:
        r = await client.post(
            f"https://api.github.com/repos/{repo_full_name}/pulls",
            headers={
                "Authorization": f"Bearer {github_token}",
                "Accept": "application/vnd.github+json",
                "User-Agent": "OMNITRIX-CodePartner",
            },
            json={"title": title[:200], "body": body[:4000], "head": head, "base": base},
        )
        data = r.json() if r.content else {}
        if r.status_code >= 400:
            return {"ok": False, "error": data.get("message") or f"GitHub HTTP {r.status_code}"}
        return {"ok": True, "url": data.get("html_url", ""), "number": data.get("number")}
