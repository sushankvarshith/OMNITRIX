"""
DANER Shell & Developer Automation Tools - Windows-compatible
Executes terminal commands (git, pip, npm, python, java, tests, servers)
with working-directory validation and confirmation gating.
"""
import logging
import subprocess
from pathlib import Path

from daner.tools.desktop import _is_authorized_path

logger = logging.getLogger("daner.tools.shell")


def shell_run(command: str, cwd: str | None = None, timeout: int = 60,
              confirmed: bool = False, **kwargs) -> dict:
    """Execute a shell command in an authorized working directory."""
    if not confirmed:
        return {
            "success": False,
            "error": "Shell execution requires confirmed=true after user approval.",
        }

    work_dir = cwd or str(Path.cwd())
    if not _is_authorized_path(work_dir) and Path(work_dir).resolve() != Path.cwd().resolve():
        return {"success": False, "error": f"Working directory not authorized: {work_dir}"}

    try:
        proc = subprocess.run(
            command,
            cwd=work_dir,
            shell=True,
            capture_output=True,
            text=True,
            timeout=min(max(int(timeout), 5), 300),
        )
        return {
            "success": proc.returncode == 0,
            "exit_code": proc.returncode,
            "stdout": (proc.stdout or "")[-6000:],
            "stderr": (proc.stderr or "")[-4000:],
        }
    except subprocess.TimeoutExpired:
        return {"success": False, "error": f"Command timed out after {timeout}s."}
    except Exception as e:
        logger.error("shell_run failed: %s", e)
        return {"success": False, "error": str(e)}


SHELL_TOOLS = {
    "shell.run": shell_run,
}
