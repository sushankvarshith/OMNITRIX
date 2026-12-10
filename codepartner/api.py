"""
CODEPARTNER FastAPI HTTP, SSE & WebSocket Terminal API Router.
All routes enforce trusted OMNITRIX proxy HMAC + per-user tenant ownership and workspace jailing.
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from codepartner.config import RATE_LIMIT_RPM, ROOT_DIR, WORKSPACES_ROOT, get_engine_readiness
from codepartner.database import CodePartnerDB
from codepartner.engine.agent_loop import CodePartnerEngine
from codepartner.engine.context_manager import detect_project_profile, invalidate_project_cache
from codepartner.sandbox.runner import (
    detect_available_runtimes,
    get_preview_status,
    run_snippet,
    run_workspace_command,
    start_preview_server,
    stop_preview_server,
)
from codepartner.security import (
    get_project_workspace_dir,
    redact_secrets,
    resolve_workspace_path,
    sanitized_sandbox_env,
    verify_internal_proxy_secret,
)
from codepartner.services.checkpoints import (
    compute_diff_against_snapshot,
    create_snapshot,
    restore_snapshot,
    revert_single_file,
)
from codepartner.services.exporter import build_project_zip_bytes, deploy_project_to_provider
from codepartner.services.git_ops import (
    clone_github_repo,
    create_github_pr,
    git_commit,
    git_create_or_switch_branch,
    git_diff,
    git_pull,
    git_push,
    git_status_and_branches,
    init_git_repo,
)

router = APIRouter()

_db: CodePartnerDB | None = None
_engine: CodePartnerEngine | None = None
_rate_buckets: dict[str, list[float]] = defaultdict(list)


def get_db() -> CodePartnerDB:
    global _db
    if _db is None:
        _db = CodePartnerDB()
    return _db


def get_engine() -> CodePartnerEngine:
    global _engine
    if _engine is None:
        _engine = CodePartnerEngine(get_db())
    return _engine


def _require_tenant(
    request: Request,
    x_omnitrix_user_id: str | None = Header(default=None),
    x_omnitrix_user_name: str | None = Header(default="Operator"),
    x_omnitrix_internal_secret: str | None = Header(default=None),
) -> tuple[str, str]:
    if not verify_internal_proxy_secret(x_omnitrix_internal_secret):
        raise HTTPException(status_code=401, detail="Unauthorized internal gateway request.")
    uid = (x_omnitrix_user_id or "").strip()
    if not uid:
        raise HTTPException(status_code=401, detail="Missing authenticated user identity.")
    now_t = time.monotonic()
    bucket = _rate_buckets[uid]
    bucket[:] = [t for t in bucket if now_t - t < 60.0]
    if len(bucket) >= RATE_LIMIT_RPM:
        raise HTTPException(status_code=429, detail="CODEPARTNER rate limit exceeded.")
    bucket.append(now_t)
    return uid, (x_omnitrix_user_name or "Operator").strip() or "Operator"


# ── Request Models ──
class PreferencesPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    default_mode: str | None = Field(default=None, pattern="^(agent|plan|ask|debug|learn|review)$")
    default_model: str | None = Field(default=None, min_length=2, max_length=120)
    learning_hints: bool | None = None
    permission_policy: str | None = Field(default=None, pattern="^(ask_sensitive|allow_workspace|read_only|ask_all)$")
    last_project_id: str | None = Field(default=None, max_length=64)
    last_session_id: str | None = Field(default=None, max_length=64)


class ProviderKeyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: str = Field(pattern="^(gemini|openai|anthropic|openrouter|ollama|vercel|netlify)$")
    secret_key: str = Field(min_length=4, max_length=512)


class ProjectCreateInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=1000)
    language: str = Field(default="general", max_length=40)
    framework: str = Field(default="", max_length=60)
    template: str = Field(default="empty", max_length=40)
    initial_files: dict[str, str] | None = None


class ProjectPatchInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    archived: bool | None = None


class GithubImportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    repo_url: str = Field(min_length=10, max_length=300)
    name: str = Field(default="", max_length=120)
    branch: str = Field(default="", max_length=100)


class LocalOpenInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: str = Field(min_length=1, max_length=500)
    name: str = Field(default="", max_length=120)


class BatchUploadFile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: str = Field(min_length=1, max_length=300)
    content: str = Field(max_length=1_500_000)


class BatchUploadInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    files: list[BatchUploadFile] = Field(min_length=1, max_length=250)


class FileWriteInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: str = Field(min_length=1, max_length=300)
    content: str = Field(max_length=1_500_000)


class FileCreateInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: str = Field(min_length=1, max_length=300)
    is_dir: bool = False
    content: str = Field(default="", max_length=500_000)


class FileRenameInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    old_path: str = Field(min_length=1, max_length=300)
    new_path: str = Field(min_length=1, max_length=300)


class SessionCreateInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    project_id: str = Field(default="", max_length=64)
    title: str = Field(default="New coding session", max_length=140)
    mode: str = Field(default="agent", pattern="^(agent|plan|ask|debug|learn|review)$")
    model_id: str = Field(default="gemini/gemini-3.5-flash-lite", max_length=120)
    workspace_kind: str = Field(default="quick", pattern="^(quick|ide)$")


class SessionPatchInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    project_id: str | None = Field(default=None, max_length=64)
    title: str | None = Field(default=None, max_length=140)
    mode: str | None = Field(default=None, pattern="^(agent|plan|ask|debug|learn|review)$")
    model_id: str | None = Field(default=None, max_length=120)
    workspace_kind: str | None = Field(default=None, pattern="^(quick|ide)$")


class PromptInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=1, max_length=32000)
    mode: str | None = Field(default=None, pattern="^(agent|plan|ask|debug|learn|review)$")
    model_id: str | None = Field(default=None, max_length=120)
    learning_hints: bool | None = None
    attachments: list[dict[str, Any]] = Field(default_factory=list, max_length=8)


class QuickExecInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    language: str = Field(min_length=1, max_length=30)
    code: str = Field(min_length=1, max_length=200_000)
    stdin: str = Field(default="", max_length=16_000)


class CommandInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    command: str = Field(min_length=1, max_length=2000)


class GitBranchInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    branch: str = Field(min_length=1, max_length=100)
    create: bool = True


class GitCommitInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message: str = Field(min_length=1, max_length=300)


class GitPushInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    branch: str = Field(default="", max_length=100)
    confirmed: bool = False


class GitPrInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    repo_full_name: str = Field(min_length=3, max_length=200)
    title: str = Field(min_length=2, max_length=200)
    body: str = Field(default="", max_length=4000)
    head: str = Field(min_length=1, max_length=100)
    base: str = Field(default="main", max_length=100)
    confirmed: bool = False


class ApprovalResolveInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    approved: bool


class DeployInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: str = Field(pattern="^(vercel|netlify)$")
    confirmed: bool = False


def _seed_template_files(workspace: Path, language: str, template: str, name: str) -> None:
    if any(workspace.iterdir()):
        return
    lang = language.lower()
    if template == "empty":
        return
    if lang in {"javascript", "typescript", "react", "html"}:
        if template == "web" or lang == "html":
            (workspace / "index.html").write_text(
                f"<!doctype html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"utf-8\" />\n  <title>{name}</title>\n  <link rel=\"stylesheet\" href=\"styles.css\" />\n</head>\n<body>\n  <main class=\"card\">\n    <h1>{name}</h1>\n    <p id=\"status\">Ready inside OMNITRIX CODEPARTNER sandbox.</p>\n    <button id=\"btn\">Run Check</button>\n  </main>\n  <script src=\"app.js\"></script>\n</body>\n</html>\n",
                encoding="utf-8",
            )
            (workspace / "styles.css").write_text(
                "body{font-family:system-ui,sans-serif;background:#080A0F;color:#E8EDF5;display:grid;place-items:center;min-height:100vh;margin:0}\n"
                ".card{background:#11151D;border:1px solid #252D39;border-radius:16px;padding:28px;max-width:460px}\n"
                "button{background:#245BFF;color:#fff;border:0;border-radius:10px;padding:10px 16px;cursor:pointer;font-weight:600}\n",
                encoding="utf-8",
            )
            (workspace / "app.js").write_text(
                "document.getElementById('btn')?.addEventListener('click', () => {\n  const el = document.getElementById('status');\n  if (el) el.textContent = 'Interactive check verified at ' + new Date().toLocaleTimeString();\n});\n",
                encoding="utf-8",
            )
        else:
            (workspace / "package.json").write_text(
                json.dumps({"name": "codepartner-project", "version": "1.0.0", "type": "module", "scripts": {"start": "node index.js", "test": "node --test"}}, indent=2),
                encoding="utf-8",
            )
            (workspace / "index.js").write_text(
                f"export function greet(name = '{name}') {{\n  return `Hello from ${{name}}`;\n}}\nif (import.meta.url === `file://${{process.argv[1]}}`) console.log(greet());\n",
                encoding="utf-8",
            )
    elif lang == "java":
        (workspace / "Main.java").write_text(
            f"public class Main {{\n    public static void main(String[] args) {{\n        System.out.println(\"Hello from {name}\");\n    }}\n}}\n",
            encoding="utf-8",
        )
    else:
        (workspace / "main.py").write_text(
            f"def main() -> None:\n    print(\"Hello from {name}\")\n\n\nif __name__ == \"__main__\":\n    main()\n",
            encoding="utf-8",
        )
        (workspace / "README.md").write_text(f"# {name}\n\nManaged inside OMNITRIX CODEPARTNER.\n", encoding="utf-8")


def _require_owned_project(db: CodePartnerDB, user_id: str, project_id: str) -> tuple[dict[str, Any], Path]:
    proj = db.get_project(user_id, project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found.")
    ws = Path(proj["workspace_path"])
    ws.mkdir(parents=True, exist_ok=True)
    return proj, ws


# ── Status, Preferences, Providers ──
@router.get("/health")
async def health():
    eng = get_engine()
    oc = await eng.opencode.check_health()
    return {
        "status": "ok",
        "service": "codepartner",
        "opencode": oc,
        "readiness": get_engine_readiness(),
    }


@router.get("/status")
async def get_status(tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, name = tenant
    db = get_db()
    eng = get_engine()
    prefs = db.get_preferences(uid)
    keys = db.list_provider_keys(uid)
    user_provs = {k["provider"] for k in keys if k["enabled"]}
    oc = await eng.opencode.check_health()
    return {
        "user": {"id": uid, "name": name},
        "preferences": prefs,
        "readiness": get_engine_readiness(user_provs),
        "runtimes": detect_available_runtimes(),
        "opencode": oc,
        "usage": db.get_usage_summary(uid),
        "provider_keys": keys,
        "projects": db.list_projects(uid),
        "sessions": db.list_sessions(uid),
    }


@router.patch("/preferences")
async def patch_preferences(body: PreferencesPatch, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    return get_db().update_preferences(uid, body.model_dump(exclude_none=True))


@router.post("/activate")
async def activate_agent(tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    prefs = get_db().update_preferences(uid, {"activated": True})
    return {"activated": True, "preferences": prefs}


@router.post("/deactivate")
async def deactivate_agent(tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    eng = get_engine()
    # Cancel active sessions & stop active preview servers for this user only
    for s in db.list_sessions(uid):
        if s.get("status") == "running":
            eng.cancel_session(s["id"])
            db.update_session(uid, s["id"], status="cancelled")
    for p in db.list_projects(uid):
        await stop_preview_server(p["id"])
    prefs = db.update_preferences(uid, {"activated": False})
    return {"activated": False, "preferences": prefs}


@router.get("/providers")
async def list_providers(tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    return {"items": get_db().list_provider_keys(uid)}


@router.post("/providers")
async def upsert_provider(body: ProviderKeyInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    return get_db().upsert_provider_key(uid, body.provider, body.secret_key)


@router.delete("/providers/{provider}")
async def remove_provider(provider: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    if not get_db().delete_provider_key(uid, provider):
        raise HTTPException(status_code=404, detail="Provider key not found.")
    return {"deleted": True}


# ── Projects ──
@router.get("/projects")
async def list_projects(include_archived: bool = False, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    return {"items": get_db().list_projects(uid, include_archived=include_archived)}


@router.post("/projects")
async def create_project(body: ProjectCreateInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    import uuid
    pid = f"prj-{uuid.uuid4().hex[:10]}"
    ws = get_project_workspace_dir(uid, pid)
    if body.initial_files:
        for rel, content in body.initial_files.items():
            dst = resolve_workspace_path(ws, rel)
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_text(content, encoding="utf-8")
    else:
        _seed_template_files(ws, body.language, body.template, body.name)
    proj = db.create_project(
        user_id=uid,
        name=body.name,
        description=body.description,
        language=body.language,
        framework=body.framework,
        workspace_path=str(ws),
        project_id=pid,
    )
    db.update_preferences(uid, {"last_project_id": pid})
    return proj


@router.post("/projects/import-github")
async def import_github_project(
    body: GithubImportInput,
    request: Request,
    tenant: tuple[str, str] = Depends(_require_tenant),
):
    uid, _ = tenant
    db = get_db()
    import uuid
    pid = f"prj-{uuid.uuid4().hex[:10]}"
    ws = get_project_workspace_dir(uid, pid)
    gh_tok = (request.headers.get("x-omnitrix-github-token") or "").strip()
    try:
        res = await clone_github_repo(ws, body.repo_url, branch=body.branch, github_token=gh_tok)
    except ValueError as ve:
        shutil.rmtree(ws, ignore_errors=True)
        raise HTTPException(status_code=400, detail=str(ve))
    if not res["ok"]:
        shutil.rmtree(ws, ignore_errors=True)
        raise HTTPException(status_code=400, detail=res["stderr"] or "Failed to clone GitHub repository.")

    inferred_name = body.name.strip() or body.repo_url.rstrip("/").split("/")[-1].removesuffix(".git")
    lang = "typescript" if (ws / "package.json").exists() else "python"
    st = await git_status_and_branches(ws)
    proj = db.create_project(
        user_id=uid,
        name=inferred_name,
        description=f"Imported from {body.repo_url}",
        language=lang,
        workspace_path=str(ws),
        git_remote=body.repo_url,
        git_branch=st.get("branch") or "main",
        project_id=pid,
    )
    db.update_preferences(uid, {"last_project_id": pid})
    return proj


@router.get("/projects/{project_id}")
async def get_project(project_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    proj, ws = _require_owned_project(get_db(), uid, project_id)
    return {**proj, "preview": get_preview_status(project_id), "profile": detect_project_profile(ws)}


@router.patch("/projects/{project_id}")
async def patch_project(project_id: str, body: ProjectPatchInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    proj = get_db().update_project(uid, project_id, body.model_dump(exclude_none=True))
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found.")
    return proj


@router.post("/projects/{project_id}/duplicate")
async def duplicate_project(project_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    src_proj, src_ws = _require_owned_project(db, uid, project_id)
    import uuid
    new_pid = f"prj-{uuid.uuid4().hex[:10]}"
    new_ws = get_project_workspace_dir(uid, new_pid)
    for p in src_ws.rglob("*"):
        rel = p.relative_to(src_ws)
        if any(part in {"node_modules", ".git", "__pycache__", ".venv"} for part in rel.parts) or rel.name.startswith(".env"):
            continue
        dst = new_ws / rel
        if p.is_dir():
            dst.mkdir(parents=True, exist_ok=True)
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, dst)
    return db.create_project(
        user_id=uid,
        name=f"{src_proj['name']} (Copy)",
        description=src_proj["description"],
        language=src_proj["language"],
        framework=src_proj["framework"],
        workspace_path=str(new_ws),
        project_id=new_pid,
    )


def _local_folder_allowed() -> bool:
    return os.getenv("CODEPARTNER_PROTOTYPE_MODE", "").lower() == "true" or os.getenv("HOST", "127.0.0.1") in {"127.0.0.1", "localhost"}


def _is_blocked_system_dir(p: Path) -> bool:
    low = str(p.resolve()).lower()
    blocked_prefixes = ("c:\\windows", "c:\\program files", "/etc", "/bin", "/usr", "/var", "/sys", "/proc")
    if any(low.startswith(b) for b in blocked_prefixes):
        return True
    if any(part.lower() in {".ssh", ".gnupg", ".aws"} for part in p.parts):
        return True
    return False


@router.get("/local/browse")
async def browse_local_folders(
    path: str = Query(default="", max_length=500),
    tenant: tuple[str, str] = Depends(_require_tenant),
):
    if not _local_folder_allowed():
        raise HTTPException(status_code=403, detail="Local filesystem browsing is disabled in hosted production mode.")
    raw = path.strip()
    if not raw:
        if os.name == "nt":
            drives = [f"{d}:\\" for d in "CDEFGHIJKLMNOPQRSTUVWXYZ" if Path(f"{d}:\\").exists()]
            home = str(Path.home())
            return {"current": "", "parent": "", "roots": drives, "home": home, "dirs": [{"name": d, "path": d} for d in drives]}
        home = Path.home()
        raw = str(home)
    target = Path(raw).expanduser()
    if not target.exists() or not target.is_dir():
        raise HTTPException(status_code=400, detail="Directory does not exist.")
    if _is_blocked_system_dir(target):
        raise HTTPException(status_code=403, detail="Protected system directory cannot be browsed.")
    dirs = []
    try:
        for child in sorted(target.iterdir(), key=lambda x: x.name.lower()):
            if child.is_dir() and not child.name.startswith((".", "$")) and child.name not in {"node_modules", "__pycache__", "System Volume Information"}:
                dirs.append({"name": child.name, "path": str(child)})
                if len(dirs) >= 120:
                    break
    except PermissionError:
        raise HTTPException(status_code=403, detail="Permission denied reading this folder.")
    parent = str(target.parent) if target.parent != target else ""
    return {"current": str(target), "parent": parent, "dirs": dirs}


@router.post("/projects/open-local")
async def open_local_folder(
    body: LocalOpenInput,
    tenant: tuple[str, str] = Depends(_require_tenant),
):
    if not _local_folder_allowed():
        raise HTTPException(status_code=403, detail="Opening local folders is disabled in hosted production mode.")
    uid, _ = tenant
    target = Path(body.path.strip()).expanduser().resolve()
    if not target.exists() or not target.is_dir():
        raise HTTPException(status_code=400, detail="Selected folder does not exist.")
    if _is_blocked_system_dir(target):
        raise HTTPException(status_code=403, detail="Protected system directory cannot be opened as a workspace.")
    db = get_db()
    # Reuse existing linked project if already opened by this user
    for p in db.list_projects(uid):
        try:
            if Path(p["workspace_path"]).resolve() == target:
                db.update_preferences(uid, {"last_project_id": p["id"]})
                return p
        except Exception:
            pass
    prof = detect_project_profile(target)
    lang = prof["languages"][0] if prof.get("languages") else "general"
    proj = db.create_project(
        user_id=uid,
        name=(body.name.strip() or target.name or "local-workspace")[:120],
        description=f"Local folder: {target}",
        language=lang,
        framework="local-link",
        workspace_path=str(target),
    )
    db.update_preferences(uid, {"last_project_id": proj["id"]})
    return proj


@router.delete("/projects/{project_id}")
async def delete_project(project_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    _, ws = _require_owned_project(db, uid, project_id)
    await stop_preview_server(project_id)
    db.delete_project(uid, project_id)
    # Only delete workspace directory on disk if it is managed inside WORKSPACES_ROOT (never delete linked user folders!)
    try:
        if ws.resolve().is_relative_to(WORKSPACES_ROOT.resolve()):
            shutil.rmtree(ws, ignore_errors=True)
    except Exception:
        pass
    return {"deleted": True}


@router.post("/projects/{project_id}/files/upload-batch")
async def upload_batch_files(
    project_id: str,
    body: BatchUploadInput,
    tenant: tuple[str, str] = Depends(_require_tenant),
):
    uid, _ = tenant
    db = get_db()
    _, ws = _require_owned_project(db, uid, project_id)
    saved: list[str] = []
    for f in body.files:
        rel_clean = f.path.replace("\\", "/").lstrip("/")
        if any(part in {"node_modules", ".git", "__pycache__", ".venv", ".venv311"} for part in rel_clean.split("/")):
            continue
        try:
            target = resolve_workspace_path(ws, rel_clean)
        except PermissionError:
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(f.content, encoding="utf-8")
        saved.append(target.relative_to(ws).as_posix())
    invalidate_project_cache(ws)
    db.update_project(uid, project_id, {"status": "ready"})
    return {"uploaded": len(saved), "paths": saved[:40]}


# ── Workspace File Management ──
@router.get("/projects/{project_id}/files")
async def list_project_files(project_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    items = []
    for p in sorted(ws.rglob("*"), key=lambda x: (not x.is_dir(), x.as_posix().lower())):
        rel = p.relative_to(ws)
        if any(part in {"node_modules", ".git", "__pycache__", ".venv", ".venv311"} for part in rel.parts) or rel.name.startswith(".env"):
            continue
        items.append({
            "path": rel.as_posix(),
            "name": p.name,
            "is_dir": p.is_dir(),
            "size": 0 if p.is_dir() else p.stat().st_size,
        })
        if len(items) >= 600:
            break
    return {"items": items}


@router.get("/projects/{project_id}/files/read")
async def read_project_file(project_id: str, path: str = Query(...), tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    try:
        target = resolve_workspace_path(ws, path)
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="File not found.")
    return {"path": target.relative_to(ws).as_posix(), "content": target.read_text(encoding="utf-8", errors="ignore")}


@router.put("/projects/{project_id}/files/write")
async def write_project_file(project_id: str, body: FileWriteInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    _, ws = _require_owned_project(db, uid, project_id)
    try:
        target = resolve_workspace_path(ws, body.path)
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(body.content, encoding="utf-8")
    invalidate_project_cache(ws)
    db.update_project(uid, project_id, {"status": "ready"})
    return {"saved": True, "path": target.relative_to(ws).as_posix(), "size": len(body.content)}


@router.post("/projects/{project_id}/files/create")
async def create_project_entry(project_id: str, body: FileCreateInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    try:
        target = resolve_workspace_path(ws, body.path)
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    if body.is_dir:
        target.mkdir(parents=True, exist_ok=True)
    else:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(body.content, encoding="utf-8")
    invalidate_project_cache(ws)
    return {"created": True, "path": target.relative_to(ws).as_posix(), "is_dir": body.is_dir}


@router.post("/projects/{project_id}/files/rename")
async def rename_project_entry(project_id: str, body: FileRenameInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    try:
        src = resolve_workspace_path(ws, body.old_path)
        dst = resolve_workspace_path(ws, body.new_path)
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    if not src.exists():
        raise HTTPException(status_code=404, detail="Source path not found.")
    dst.parent.mkdir(parents=True, exist_ok=True)
    src.rename(dst)
    invalidate_project_cache(ws)
    return {"renamed": True, "path": dst.relative_to(ws).as_posix()}


@router.delete("/projects/{project_id}/files")
async def delete_project_entry(project_id: str, path: str = Query(...), tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    try:
        target = resolve_workspace_path(ws, path)
    except PermissionError as pe:
        raise HTTPException(status_code=403, detail=str(pe))
    if not target.exists():
        raise HTTPException(status_code=404, detail="Path not found.")
    if target.is_dir():
        shutil.rmtree(target)
    else:
        target.unlink()
    invalidate_project_cache(ws)
    return {"deleted": True}


@router.get("/projects/{project_id}/files/search")
async def search_project_files(project_id: str, q: str = Query(min_length=1, max_length=120), tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    import re
    try:
        rx = re.compile(re.escape(q), re.I)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid search query.")
    matches = []
    for p in sorted(ws.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(ws)
        if any(part in {"node_modules", ".git", "__pycache__", ".venv"} for part in rel.parts) or rel.name.startswith(".env"):
            continue
        try:
            for idx, line in enumerate(p.read_text(encoding="utf-8", errors="ignore").splitlines(), start=1):
                if rx.search(line):
                    matches.append({"path": rel.as_posix(), "line": idx, "preview": line[:180]})
                    if len(matches) >= 120:
                        return {"items": matches}
        except OSError:
            continue
    return {"items": matches}


# ── Workspace Execution, Terminal & Live Preview ──
@router.post("/projects/{project_id}/run")
async def run_project_command(project_id: str, body: CommandInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    return await run_workspace_command(workspace_dir=ws, command=body.command, session_key=f"cmd:{project_id}")


@router.post("/projects/{project_id}/preview/start")
async def preview_start(project_id: str, body: dict[str, Any] | None = None, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    cmd = str((body or {}).get("command") or "")
    res = await start_preview_server(project_id=project_id, workspace_dir=ws, command=cmd or None)
    if not res.get("ok"):
        raise HTTPException(status_code=400, detail=res.get("error") or "Unable to start preview server.")
    return res


@router.post("/projects/{project_id}/preview/stop")
async def preview_stop(project_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _require_owned_project(get_db(), uid, project_id)
    return await stop_preview_server(project_id)


@router.get("/projects/{project_id}/preview/status")
async def preview_status(project_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _require_owned_project(get_db(), uid, project_id)
    return get_preview_status(project_id)


@router.api_route("/preview/{project_id}/{subpath:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
async def preview_proxy(project_id: str, subpath: str, request: Request, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _require_owned_project(get_db(), uid, project_id)
    st = get_preview_status(project_id)
    if not st["running"] or not st["port"]:
        raise HTTPException(status_code=503, detail="Preview server is not running. Click Preview/Run first.")
    qs = f"?{request.url.query}" if request.url.query else ""
    target = f"http://127.0.0.1:{st['port']}/{subpath.lstrip('/')}{qs}"
    body_bytes = await request.body() if request.method not in {"GET", "HEAD"} else None
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            upstream = await client.request(
                request.method,
                target,
                content=body_bytes,
                headers={"accept": request.headers.get("accept", "*/*")},
            )
            return Response(
                content=upstream.content,
                status_code=upstream.status_code,
                media_type=upstream.headers.get("content-type", "text/html"),
            )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Preview upstream unreachable: {e}")


@router.websocket("/ws/terminal/{project_id}")
async def interactive_terminal_ws(ws: WebSocket, project_id: str):
    uid = (ws.headers.get("x-omnitrix-user-id") or "").strip()
    secret = ws.headers.get("x-omnitrix-internal-secret")
    if not uid or not verify_internal_proxy_secret(secret):
        await ws.close(code=1008)
        return
    proj = get_db().get_project(uid, project_id)
    if not proj:
        await ws.close(code=1008)
        return
    ws_dir = Path(proj["workspace_path"])
    ws_dir.mkdir(parents=True, exist_ok=True)
    await ws.accept()

    env = sanitized_sandbox_env(ws_dir)
    venv_scripts = str(ROOT_DIR / ".venv311" / "Scripts")
    if Path(venv_scripts).exists():
        env["PATH"] = venv_scripts + os.pathsep + env.get("PATH", "")

    shell = ["powershell", "-NoLogo", "-NoProfile", "-NoExit"] if os.name == "nt" else ["bash", "-i"]
    proc = await asyncio.create_subprocess_exec(
        *shell,
        cwd=str(ws_dir),
        env=env,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )

    async def pump_stdout():
        try:
            while proc.stdout:
                chunk = await proc.stdout.read(2048)
                if not chunk:
                    break
                await ws.send_text(redact_secrets(chunk.decode("utf-8", errors="ignore")))
        except Exception:
            pass

    pump_task = asyncio.create_task(pump_stdout())
    try:
        while True:
            data = await ws.receive_text()
            if proc.stdin:
                proc.stdin.write(data.encode("utf-8"))
                await proc.stdin.drain()
    except WebSocketDisconnect:
        pass
    finally:
        pump_task.cancel()
        if proc.returncode is None:
            try:
                proc.kill()
            except Exception:
                pass


# ── Git, Checkpoints, Export, Deploy ──
@router.get("/projects/{project_id}/git/status")
async def get_git_status(project_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    return await git_status_and_branches(ws)


@router.post("/projects/{project_id}/git/init")
async def post_git_init(project_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    return await init_git_repo(ws)


@router.post("/projects/{project_id}/git/branch")
async def post_git_branch(project_id: str, body: GitBranchInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    _, ws = _require_owned_project(db, uid, project_id)
    res = await git_create_or_switch_branch(ws, body.branch, create=body.create)
    if res["ok"]:
        db.update_project(uid, project_id, {"git_branch": body.branch})
    return res


@router.get("/projects/{project_id}/git/diff")
async def get_git_diff_route(project_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    return await git_diff(ws)


@router.post("/projects/{project_id}/git/commit")
async def post_git_commit(project_id: str, body: GitCommitInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, name = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    return await git_commit(ws, body.message, author_name=name)


@router.post("/projects/{project_id}/git/pull")
async def post_git_pull(project_id: str, request: Request, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    gh_tok = (request.headers.get("x-omnitrix-github-token") or "").strip()
    return await git_pull(ws, github_token=gh_tok)


@router.post("/projects/{project_id}/git/push")
async def post_git_push(project_id: str, body: GitPushInput, request: Request, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _, ws = _require_owned_project(get_db(), uid, project_id)
    if not body.confirmed:
        raise HTTPException(status_code=409, detail="Explicit confirmation required before pushing commits to remote GitHub repository.")
    gh_tok = (request.headers.get("x-omnitrix-github-token") or "").strip()
    res = await git_push(ws, branch=body.branch, github_token=gh_tok)
    if not res["ok"]:
        raise HTTPException(status_code=400, detail=res["stderr"] or "Git push failed.")
    return res


@router.post("/projects/{project_id}/git/pr")
async def post_git_pr(project_id: str, body: GitPrInput, request: Request, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _require_owned_project(get_db(), uid, project_id)
    if not body.confirmed:
        raise HTTPException(status_code=409, detail="Explicit confirmation required before creating a Pull Request.")
    gh_tok = (request.headers.get("x-omnitrix-github-token") or "").strip()
    return await create_github_pr(
        repo_full_name=body.repo_full_name,
        title=body.title,
        body=body.body,
        head=body.head,
        base=body.base,
        github_token=gh_tok,
    )


@router.get("/projects/{project_id}/checkpoints")
async def list_checkpoints(project_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    _require_owned_project(get_db(), uid, project_id)
    return {"items": get_db().list_checkpoints(uid, project_id)}


@router.post("/projects/{project_id}/checkpoints")
async def create_manual_checkpoint(project_id: str, body: dict[str, Any] | None = None, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    _, ws = _require_owned_project(db, uid, project_id)
    label = str((body or {}).get("label") or "Manual checkpoint")
    snap_dir, summary = create_snapshot(ws, project_id)
    return db.save_checkpoint(project_id=project_id, user_id=uid, session_id="", label=label, snapshot_dir=snap_dir, summary=summary)


@router.get("/projects/{project_id}/checkpoints/{checkpoint_id}/diff")
async def checkpoint_diff(project_id: str, checkpoint_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    _, ws = _require_owned_project(db, uid, project_id)
    chk = db.get_checkpoint(uid, checkpoint_id)
    if not chk or chk["project_id"] != project_id:
        raise HTTPException(status_code=404, detail="Checkpoint not found.")
    return compute_diff_against_snapshot(ws, chk["snapshot_dir"])


@router.post("/projects/{project_id}/checkpoints/{checkpoint_id}/restore")
async def checkpoint_restore(project_id: str, checkpoint_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    _, ws = _require_owned_project(db, uid, project_id)
    chk = db.get_checkpoint(uid, checkpoint_id)
    if not chk or chk["project_id"] != project_id:
        raise HTTPException(status_code=404, detail="Checkpoint not found.")
    return restore_snapshot(ws, chk["snapshot_dir"])


@router.post("/projects/{project_id}/checkpoints/{checkpoint_id}/revert-file")
async def checkpoint_revert_file(project_id: str, checkpoint_id: str, body: dict[str, str], tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    _, ws = _require_owned_project(db, uid, project_id)
    chk = db.get_checkpoint(uid, checkpoint_id)
    if not chk or chk["project_id"] != project_id:
        raise HTTPException(status_code=404, detail="Checkpoint not found.")
    return revert_single_file(ws, chk["snapshot_dir"], body.get("path", ""))


@router.get("/projects/{project_id}/export")
async def export_project_zip(project_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    proj, ws = _require_owned_project(get_db(), uid, project_id)
    zip_bytes = build_project_zip_bytes(ws)
    safe_name = "".join(c if c.isalnum() or c in {"-", "_"} else "_" for c in proj["name"])[:48] or "project"
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}.zip"'},
    )


@router.post("/projects/{project_id}/deploy")
async def deploy_project(project_id: str, body: DeployInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    if not body.confirmed:
        raise HTTPException(status_code=409, detail="Explicit confirmation required before deploying externally.")
    db = get_db()
    proj, ws = _require_owned_project(db, uid, project_id)
    tok = db.get_decrypted_provider_key(uid, body.provider) or ""
    res = await deploy_project_to_provider(
        provider=body.provider,
        project_name=proj["name"],
        workspace_dir=ws,
        api_token=tok,
    )
    if not res["ok"]:
        raise HTTPException(status_code=400, detail=res["error"])
    return res


# ── Coding Sessions, Prompts, Quick Execution & SSE Events ──
@router.get("/sessions")
async def list_sessions(project_id: str | None = None, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    return {"items": get_db().list_sessions(uid, project_id=project_id)}


@router.post("/sessions")
async def create_session(body: SessionCreateInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    if body.project_id:
        _require_owned_project(db, uid, body.project_id)
    ses = db.create_session(
        user_id=uid,
        project_id=body.project_id,
        title=body.title,
        mode=body.mode,
        model_id=body.model_id,
        workspace_kind=body.workspace_kind,
    )
    db.update_preferences(uid, {"last_session_id": ses["id"], **({"last_project_id": body.project_id} if body.project_id else {})})
    return ses


@router.get("/sessions/{session_id}")
async def get_session_detail(session_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    ses = db.get_session(uid, session_id)
    if not ses:
        raise HTTPException(status_code=404, detail="Session not found.")
    return {
        "session": ses,
        "messages": db.list_messages(uid, session_id),
        "tool_events": db.list_tool_events(uid, session_id),
        "approvals": db.list_approvals(uid, session_id),
    }


@router.patch("/sessions/{session_id}")
async def patch_session(session_id: str, body: SessionPatchInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    if body.project_id:
        _require_owned_project(db, uid, body.project_id)
    ses = db.update_session(uid, session_id, body.model_dump(exclude_none=True))
    if not ses:
        raise HTTPException(status_code=404, detail="Session not found.")
    return ses


@router.post("/sessions/{session_id}/prompt")
async def submit_prompt(session_id: str, body: PromptInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    eng = get_engine()
    try:
        return await eng.run_prompt(
            user_id=uid,
            session_id=session_id,
            prompt_text=body.text,
            mode=body.mode,
            model_id=body.model_id,
            attachments=body.attachments,
            learning_hints=body.learning_hints,
        )
    except ValueError as ve:
        raise HTTPException(status_code=404, detail=str(ve))


@router.post("/sessions/{session_id}/cancel")
async def cancel_session_run(session_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    ses = db.get_session(uid, session_id)
    if not ses:
        raise HTTPException(status_code=404, detail="Session not found.")
    cancelled = get_engine().cancel_session(session_id)
    db.update_session(uid, session_id, status="cancelled")
    return {"cancelled": cancelled, "status": "cancelled"}


@router.get("/sessions/{session_id}/events")
async def session_sse(session_id: str, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    ses = get_db().get_session(uid, session_id)
    if not ses:
        raise HTTPException(status_code=404, detail="Session not found.")
    eng = get_engine()
    q = eng.subscribe_sse(session_id)

    async def gen():
        try:
            yield f"data: {json.dumps({'type': 'connected', 'session_id': session_id})}\n\n"
            while True:
                try:
                    ev = await asyncio.wait_for(q.get(), timeout=15.0)
                    yield f"data: {json.dumps(ev)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            eng.unsubscribe_sse(session_id, q)

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/approvals/{approval_id}/resolve")
async def resolve_approval(approval_id: str, body: ApprovalResolveInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    rec = get_db().resolve_approval(uid, approval_id, body.approved)
    if not rec:
        raise HTTPException(status_code=404, detail="Pending approval not found.")
    get_engine().notify_approval(approval_id, body.approved)
    return rec


@router.post("/quick/execute")
async def quick_execute(body: QuickExecInput, tenant: tuple[str, str] = Depends(_require_tenant)):
    uid, _ = tenant
    db = get_db()
    res = await run_snippet(language=body.language, code=body.code, stdin_data=body.stdin)
    db.record_usage(
        user_id=uid,
        session_id="quick_exec",
        provider="sandbox",
        model=body.language,
        tokens_in=0,
        tokens_out=0,
        cost_usd=0.0,
        exec_seconds=round(res.get("duration_ms", 0) / 1000.0, 2),
    )
    return res
