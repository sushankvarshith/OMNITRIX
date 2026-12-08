"""
DANER File & Folder Management Tools - Windows-compatible
Supports listing, reading, writing, searching, moving, copying, renaming,
organizing by type, zipping/extracting, duplicate finding, and content search.
"""
import hashlib
import logging
import shutil
import zipfile
from pathlib import Path

from daner.tools.desktop import _is_authorized_path, resolve_user_path

logger = logging.getLogger("daner.tools.files")

_FILE_CATEGORIES: dict[str, set[str]] = {
    "Documents": {".pdf", ".doc", ".docx", ".txt", ".md", ".rtf", ".odt", ".csv", ".xlsx", ".xls", ".pptx", ".ppt"},
    "Images": {".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".svg", ".ico"},
    "Videos": {".mp4", ".mkv", ".avi", ".mov", ".webm"},
    "Audio": {".mp3", ".wav", ".flac", ".aac", ".ogg", ".m4a"},
    "Archives": {".zip", ".rar", ".7z", ".tar", ".gz"},
    "Code": {".py", ".js", ".ts", ".tsx", ".jsx", ".java", ".cpp", ".c", ".h", ".html", ".css", ".json", ".yaml", ".yml"},
    "Installers": {".exe", ".msi", ".msix"},
}


def _reject_unauthorized(path: str) -> dict | None:
    if not _is_authorized_path(path):
        return {"success": False, "error": f"Path not in authorized directories: {path}"}
    return None


def files_list_directory(path: str, **kwargs) -> dict:
    err = _reject_unauthorized(path)
    if err:
        return {"files": [], **err}
    try:
        p = resolve_user_path(path)
        if not p.exists() or not p.is_dir():
            return {"files": [], "error": f"Directory not found: {path}"}
        entries = sorted(
            [f"{item.name}/" if item.is_dir() else item.name for item in p.iterdir()]
        )
        return {"files": entries[:200], "total": len(entries)}
    except Exception as e:
        return {"files": [], "error": str(e)}


def files_read_file(file_path: str, max_chars: int = 100000, **kwargs) -> dict:
    err = _reject_unauthorized(file_path)
    if err:
        return {"content": "", **err}
    try:
        p = resolve_user_path(file_path)
        if not p.exists():
            return {"content": "", "error": f"File not found: {file_path}"}
        content = p.read_text(encoding="utf-8", errors="replace")[:max_chars]
        return {"content": content, "size_bytes": p.stat().st_size}
    except Exception as e:
        return {"content": "", "size_bytes": 0, "error": str(e)}


def files_write_file(file_path: str, content: str, **kwargs) -> dict:
    err = _reject_unauthorized(file_path)
    if err:
        return {"bytes_written": 0, **err}
    try:
        p = resolve_user_path(file_path)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content, encoding="utf-8")
        return {"success": True, "bytes_written": len(content.encode("utf-8")), "path": str(p)}
    except Exception as e:
        return {"success": False, "bytes_written": 0, "error": str(e)}


def files_search_files(pattern: str, path: str | None = None, **kwargs) -> dict:
    root = resolve_user_path(path) if path else Path.home()
    err = _reject_unauthorized(str(root))
    if err:
        return {"matches": [], **err}
    try:
        if not root.exists():
            return {"matches": [], "error": f"Search root not found: {root}"}
        glob_pat = pattern if any(c in pattern for c in "*?[]") else f"*{pattern}*"
        matches = [str(p) for p in root.rglob(glob_pat)][:100]
        return {"matches": matches}
    except Exception as e:
        return {"matches": [], "error": str(e)}


def files_create_directory(path: str, **kwargs) -> dict:
    err = _reject_unauthorized(path)
    if err:
        return err
    try:
        resolved = resolve_user_path(path)
        resolved.mkdir(parents=True, exist_ok=True)
        return {"success": True, "path": str(resolved)}
    except Exception as e:
        return {"success": False, "error": str(e), "path": path}


def files_rename(source_path: str, new_name: str, **kwargs) -> dict:
    err = _reject_unauthorized(source_path)
    if err:
        return err
    try:
        src = resolve_user_path(source_path)
        if not src.exists():
            return {"success": False, "error": f"Source not found: {source_path}"}
        dst = src.parent / new_name
        err_dst = _reject_unauthorized(str(dst))
        if err_dst:
            return err_dst
        src.rename(dst)
        return {"success": True, "new_path": str(dst)}
    except Exception as e:
        return {"success": False, "error": str(e)}


def files_copy(source_path: str, destination_path: str, **kwargs) -> dict:
    for p in (source_path, destination_path):
        err = _reject_unauthorized(p)
        if err:
            return err
    try:
        src = resolve_user_path(source_path)
        dst = resolve_user_path(destination_path)
        if not src.exists():
            return {"success": False, "error": f"Source not found: {source_path}"}
        if src.is_dir():
            shutil.copytree(src, dst, dirs_exist_ok=True)
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
        return {"success": True, "destination": str(dst)}
    except Exception as e:
        return {"success": False, "error": str(e)}


def files_move(source_path: str, destination_path: str, **kwargs) -> dict:
    for p in (source_path, destination_path):
        err = _reject_unauthorized(p)
        if err:
            return err
    try:
        src = resolve_user_path(source_path)
        dst = resolve_user_path(destination_path)
        if not src.exists():
            return {"success": False, "error": f"Source not found: {source_path}"}
        dst.parent.mkdir(parents=True, exist_ok=True)
        moved_to = shutil.move(str(src), str(dst))
        return {"success": True, "destination": str(moved_to)}
    except Exception as e:
        return {"success": False, "error": str(e)}


def files_organize_by_type(directory: str, **kwargs) -> dict:
    err = _reject_unauthorized(directory)
    if err:
        return err
    try:
        root = resolve_user_path(directory)
        if not root.is_dir():
            return {"success": False, "error": f"Directory not found: {directory}"}
        moved_count = 0
        summary: dict[str, int] = {}
        for item in list(root.iterdir()):
            if not item.is_file():
                continue
            ext = item.suffix.lower()
            category = "Other"
            for cat, exts in _FILE_CATEGORIES.items():
                if ext in exts:
                    category = cat
                    break
            target_dir = root / category
            target_dir.mkdir(exist_ok=True)
            shutil.move(str(item), str(target_dir / item.name))
            moved_count += 1
            summary[category] = summary.get(category, 0) + 1
        return {"success": True, "moved_count": moved_count, "categories": summary}
    except Exception as e:
        return {"success": False, "error": str(e)}


def files_compress_zip(source_path: str, output_zip: str, **kwargs) -> dict:
    for p in (source_path, output_zip):
        err = _reject_unauthorized(p)
        if err:
            return err
    try:
        src = resolve_user_path(source_path)
        out = resolve_user_path(output_zip)
        if not src.exists():
            return {"success": False, "error": f"Source not found: {source_path}"}
        out.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
            if src.is_dir():
                for file in src.rglob("*"):
                    if file.is_file():
                        zf.write(file, file.relative_to(src.parent))
            else:
                zf.write(src, src.name)
        return {"success": True, "zip_path": str(out), "size_bytes": out.stat().st_size}
    except Exception as e:
        return {"success": False, "error": str(e)}


def files_extract_zip(zip_path: str, extract_to: str, **kwargs) -> dict:
    for p in (zip_path, extract_to):
        err = _reject_unauthorized(p)
        if err:
            return err
    try:
        zp = resolve_user_path(zip_path)
        dst = resolve_user_path(extract_to)
        if not zp.exists():
            return {"success": False, "error": f"ZIP not found: {zip_path}"}
        dst.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(zp, "r") as zf:
            zf.extractall(dst)
            names = zf.namelist()
        return {"success": True, "extracted_to": str(dst), "files_count": len(names)}
    except Exception as e:
        return {"success": False, "error": str(e)}


def files_find_duplicates(directory: str, **kwargs) -> dict:
    err = _reject_unauthorized(directory)
    if err:
        return {"duplicates": [], **err}
    try:
        root = resolve_user_path(directory)
        if not root.is_dir():
            return {"duplicates": [], "error": f"Directory not found: {directory}"}
        by_size: dict[int, list[Path]] = {}
        for f in root.rglob("*"):
            if f.is_file():
                by_size.setdefault(f.stat().st_size, []).append(f)

        hashes: dict[str, list[str]] = {}
        for size_group in by_size.values():
            if len(size_group) < 2:
                continue
            for f in size_group:
                h = hashlib.sha256(f.read_bytes()).hexdigest()
                hashes.setdefault(h, []).append(str(f))

        dups = [paths for paths in hashes.values() if len(paths) > 1]
        return {"duplicates": dups[:50], "groups_found": len(dups)}
    except Exception as e:
        return {"duplicates": [], "error": str(e)}


def files_search_content(directory: str, query: str, extensions: list[str] | None = None, **kwargs) -> dict:
    err = _reject_unauthorized(directory)
    if err:
        return {"matches": [], **err}
    try:
        root = resolve_user_path(directory)
        if not root.is_dir():
            return {"matches": [], "error": f"Directory not found: {directory}"}
        q_lower = query.lower()
        ext_set = {e.lower() if e.startswith(".") else f".{e.lower()}" for e in extensions} if extensions else None
        matches = []
        for f in root.rglob("*"):
            if not f.is_file():
                continue
            if ext_set and f.suffix.lower() not in ext_set:
                continue
            if f.stat().st_size > 2 * 1024 * 1024:
                continue
            try:
                text = f.read_text(encoding="utf-8", errors="ignore")
                if q_lower in text.lower():
                    matches.append(str(f))
                    if len(matches) >= 50:
                        break
            except Exception:
                continue
        return {"matches": matches}
    except Exception as e:
        return {"matches": [], "error": str(e)}


FILE_TOOLS = {
    "files.list_directory": files_list_directory,
    "files.read_file": files_read_file,
    "files.write_file": files_write_file,
    "files.search_files": files_search_files,
    "files.create_directory": files_create_directory,
    "files.rename": files_rename,
    "files.copy": files_copy,
    "files.move": files_move,
    "files.organize_by_type": files_organize_by_type,
    "files.compress_zip": files_compress_zip,
    "files.extract_zip": files_extract_zip,
    "files.find_duplicates": files_find_duplicates,
    "files.search_content": files_search_content,
}
