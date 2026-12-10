"""
Workspace Checkpoints & Unified/Side-by-Side Diff Engine.
Creates snapshots before AI edits so users can review, accept, reject individual files, or restore checkpoints.
"""
from __future__ import annotations

import difflib
import shutil
import uuid
from pathlib import Path
from typing import Any

from codepartner.config import DATA_DIR
from codepartner.security import resolve_workspace_path

CHECKPOINTS_ROOT = DATA_DIR / "codepartner_checkpoints"
CHECKPOINTS_ROOT.mkdir(parents=True, exist_ok=True)

_SKIP_DIRS = {".git", "node_modules", ".venv", ".venv311", "__pycache__", "dist", ".next", ".cache"}


def _iter_project_files(root: Path, *, max_files: int = 400, max_bytes: int = 512_000) -> dict[str, Path]:
    files: dict[str, Path] = {}
    if not root.exists():
        return files
    for p in sorted(root.rglob("*")):
        if len(files) >= max_files:
            break
        if p.is_dir():
            continue
        rel_parts = p.relative_to(root).parts
        if any(part in _SKIP_DIRS for part in rel_parts):
            continue
        if rel_parts[0].lower().startswith(".env"):
            continue
        try:
            if p.stat().st_size > max_bytes:
                continue
        except OSError:
            continue
        files[p.relative_to(root).as_posix()] = p
    return files


def create_snapshot(workspace_dir: Path, project_id: str) -> tuple[str, dict[str, Any]]:
    snap_id = f"snap-{uuid.uuid4().hex[:10]}"
    snap_dir = (CHECKPOINTS_ROOT / project_id / snap_id).resolve()
    snap_dir.mkdir(parents=True, exist_ok=True)
    files = _iter_project_files(workspace_dir)
    for rel, src in files.items():
        dst = snap_dir / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
    return str(snap_dir), {"file_count": len(files)}


def compute_diff_against_snapshot(workspace_dir: Path, snapshot_dir: str) -> dict[str, Any]:
    snap_root = Path(snapshot_dir)
    before_files = _iter_project_files(snap_root) if snap_root.exists() else {}
    after_files = _iter_project_files(workspace_dir)

    all_paths = sorted(set(before_files) | set(after_files))
    changed_files: list[dict[str, Any]] = []
    total_added = 0
    total_removed = 0

    for rel in all_paths:
        old_text = ""
        new_text = ""
        existed_before = rel in before_files
        exists_now = rel in after_files
        if existed_before:
            try:
                old_text = before_files[rel].read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
        if exists_now:
            try:
                new_text = after_files[rel].read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
        if existed_before and exists_now and old_text == new_text:
            continue

        change_type = "modified" if (existed_before and exists_now) else ("added" if exists_now else "deleted")
        old_lines = old_text.splitlines()
        new_lines = new_text.splitlines()
        diff_lines = list(
            difflib.unified_diff(
                old_lines,
                new_lines,
                fromfile=f"a/{rel}",
                tofile=f"b/{rel}",
                lineterm="",
            )
        )
        added = sum(1 for ln in diff_lines if ln.startswith("+") and not ln.startswith("+++"))
        removed = sum(1 for ln in diff_lines if ln.startswith("-") and not ln.startswith("---"))
        total_added += added
        total_removed += removed
        changed_files.append({
            "path": rel,
            "status": change_type,
            "lines_added": added,
            "lines_removed": removed,
            "unified_diff": "\n".join(diff_lines[:300]),
            "before_preview": old_text[:12000],
            "after_preview": new_text[:12000],
        })

    return {
        "files": changed_files,
        "total_changed": len(changed_files),
        "lines_added": total_added,
        "lines_removed": total_removed,
    }


def restore_snapshot(workspace_dir: Path, snapshot_dir: str) -> dict[str, Any]:
    snap_root = Path(snapshot_dir)
    if not snap_root.exists():
        raise FileNotFoundError("Checkpoint snapshot directory not found.")
    snap_files = _iter_project_files(snap_root)
    curr_files = _iter_project_files(workspace_dir)

    # Remove files created after checkpoint
    removed = 0
    for rel, curr_path in curr_files.items():
        if rel not in snap_files and curr_path.exists():
            curr_path.unlink(missing_ok=True)
            removed += 1

    restored = 0
    for rel, src in snap_files.items():
        dst = resolve_workspace_path(workspace_dir, rel)
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        restored += 1

    return {"restored_files": restored, "removed_new_files": removed}


def revert_single_file(workspace_dir: Path, snapshot_dir: str, rel_path: str) -> dict[str, Any]:
    snap_root = Path(snapshot_dir)
    target = resolve_workspace_path(workspace_dir, rel_path)
    src = (snap_root / rel_path).resolve()
    if snap_root.resolve() not in src.parents:
        raise PermissionError("Invalid checkpoint path.")
    if src.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, target)
        return {"reverted": rel_path, "action": "restored"}
    if target.exists():
        target.unlink()
        return {"reverted": rel_path, "action": "deleted_new_file"}
    return {"reverted": rel_path, "action": "unchanged"}
