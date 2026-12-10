"""
Project ZIP Export & Real Cloud Deployment Connectors (Vercel / Netlify).
Excludes secrets and build caches from ZIP exports; never fabricates fake deployment URLs.
"""
from __future__ import annotations

import io
import zipfile
from pathlib import Path
from typing import Any

import httpx

_EXPORT_SKIP_DIRS = {".git", "node_modules", ".venv", ".venv311", "__pycache__", ".pytest_cache"}
_EXPORT_SKIP_FILES = {".env", ".env.local", ".env.production", "id_rsa", "id_ed25519"}


def build_project_zip_bytes(workspace_dir: Path) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        if workspace_dir.exists():
            for p in sorted(workspace_dir.rglob("*")):
                if p.is_dir():
                    continue
                rel = p.relative_to(workspace_dir)
                if any(part in _EXPORT_SKIP_DIRS for part in rel.parts):
                    continue
                if rel.name.lower() in _EXPORT_SKIP_FILES or rel.name.lower().startswith(".env.") or rel.suffix.lower() in {".pem", ".key"}:
                    continue
                try:
                    if p.stat().st_size > 2_000_000:
                        continue
                    zf.write(p, arcname=rel.as_posix())
                except OSError:
                    continue
    return buf.getvalue()


async def deploy_project_to_provider(
    *,
    provider: str,
    project_name: str,
    workspace_dir: Path,
    api_token: str,
) -> dict[str, Any]:
    prov = provider.lower().strip()
    if not api_token:
        return {
            "ok": False,
            "provider": prov,
            "error": f"No {prov.title()} deploy token configured. Connect your {prov.title()} API token in Settings or export the project ZIP.",
        }

    files_payload: list[dict[str, str]] = []
    for p in sorted(workspace_dir.rglob("*")):
        if p.is_dir():
            continue
        rel = p.relative_to(workspace_dir)
        if any(part in _EXPORT_SKIP_DIRS for part in rel.parts):
            continue
        if rel.name.lower().startswith(".env"):
            continue
        try:
            if p.stat().st_size > 512_000:
                continue
            files_payload.append({"file": rel.as_posix(), "data": p.read_text(encoding="utf-8", errors="ignore")})
        except OSError:
            continue

    if not files_payload:
        return {"ok": False, "provider": prov, "error": "Workspace has no deployable files."}

    if prov == "vercel":
        safe_name = "".join(c if c.isalnum() or c == "-" else "-" for c in project_name.lower()).strip("-") or "codepartner-app"
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                r = await client.post(
                    "https://api.vercel.com/v13/deployments",
                    headers={"Authorization": f"Bearer {api_token}", "Content-Type": "application/json"},
                    json={"name": safe_name[:48], "files": files_payload[:100]},
                )
                data = r.json() if r.content else {}
                if r.status_code >= 400:
                    return {"ok": False, "provider": "vercel", "error": (data.get("error") or {}).get("message") or f"Vercel HTTP {r.status_code}"}
                url = data.get("url") or ""
                if url and not url.startswith("http"):
                    url = f"https://{url}"
                return {"ok": True, "provider": "vercel", "deployment_id": data.get("id", ""), "url": url, "status": data.get("readyState", "INITIALIZING")}
        except Exception as e:
            return {"ok": False, "provider": "vercel", "error": str(e)}

    if prov == "netlify":
        zip_bytes = build_project_zip_bytes(workspace_dir)
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                site_r = await client.post(
                    "https://api.netlify.com/api/v1/sites",
                    headers={"Authorization": f"Bearer {api_token}", "Content-Type": "application/json"},
                    json={},
                )
                if site_r.status_code >= 400:
                    return {"ok": False, "provider": "netlify", "error": f"Netlify create site HTTP {site_r.status_code}"}
                site_id = (site_r.json() or {}).get("id")
                dep_r = await client.post(
                    f"https://api.netlify.com/api/v1/sites/{site_id}/deploys",
                    headers={"Authorization": f"Bearer {api_token}", "Content-Type": "application/zip"},
                    content=zip_bytes,
                )
                ddata = dep_r.json() if dep_r.content else {}
                if dep_r.status_code >= 400:
                    return {"ok": False, "provider": "netlify", "error": f"Netlify deploy HTTP {dep_r.status_code}"}
                return {"ok": True, "provider": "netlify", "deployment_id": ddata.get("id", ""), "url": ddata.get("ssl_url") or ddata.get("url", ""), "status": ddata.get("state", "uploading")}
        except Exception as e:
            return {"ok": False, "provider": "netlify", "error": str(e)}

    return {"ok": False, "provider": prov, "error": f"Direct API deploy for '{prov}' requires ZIP export or manual CLI setup."}
