"""Shell / process tools.

On Windows this drives PowerShell; elsewhere it uses the POSIX shell so the
code stays testable on Linux/CI.
"""

from __future__ import annotations

import asyncio
import os
import platform
import shutil
import subprocess
from typing import Any

IS_WINDOWS = platform.system() == "Windows"
DEFAULT_TIMEOUT = 120


def _shell_command(command: str) -> list[str]:
    if IS_WINDOWS:
        return [
            "powershell",
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            command,
        ]
    return ["/bin/sh", "-c", command]


def _resolve_cwd(cwd: str | None) -> tuple[str | None, str | None]:
    """Validate the working directory.

    Returns (directory, error). An empty or whitespace-only value means "use
    the current directory"; a directory that does not exist is reported as a
    clear error instead of a confusing "shell unavailable" failure.
    """
    if cwd is None:
        return None, None
    target = str(cwd).strip()
    if not target:
        return None, None
    expanded = os.path.expanduser(target)
    if not os.path.isdir(expanded):
        return None, f"Working directory does not exist: {target}"
    return expanded, None


async def run_command(
    command: str,
    timeout: int = DEFAULT_TIMEOUT,
    cwd: str | None = None,
    env: dict[str, str] | None = None,
) -> dict[str, Any]:
    work_dir, cwd_error = _resolve_cwd(cwd)
    if cwd_error:
        return {"ok": False, "error": cwd_error}

    merged_env = {**os.environ, **(env or {})}
    try:
        proc = await asyncio.create_subprocess_exec(
            *_shell_command(command),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            cwd=work_dir,
            env=merged_env,
        )
    except FileNotFoundError as exc:
        return {"ok": False, "error": f"Shell unavailable: {exc}"}
    except OSError as exc:
        return {"ok": False, "error": f"Could not start the shell: {exc}"}

    try:
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=timeout)
    except asyncio.TimeoutError:
        proc.kill()
        return {"ok": False, "error": f"Command timed out after {timeout}s", "timeout": True}

    out = stdout.decode("utf-8", errors="replace")
    err = stderr.decode("utf-8", errors="replace")
    return {
        "ok": proc.returncode == 0,
        "returncode": proc.returncode,
        "stdout": out[-20000:],
        "stderr": err[-8000:],
        "command": command,
    }


def run_command_sync(command: str, timeout: int = DEFAULT_TIMEOUT) -> dict[str, Any]:
    try:
        completed = subprocess.run(
            _shell_command(command),
            capture_output=True,
            text=True,
            timeout=timeout,
            errors="replace",
        )
    except FileNotFoundError as exc:
        return {"ok": False, "error": f"Shell unavailable: {exc}"}
    except OSError as exc:
        return {"ok": False, "error": f"Could not start the shell: {exc}"}
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": f"Command timed out after {timeout}s", "timeout": True}
    return {
        "ok": completed.returncode == 0,
        "returncode": completed.returncode,
        "stdout": (completed.stdout or "")[-20000:],
        "stderr": (completed.stderr or "")[-8000:],
        "command": command,
    }


async def open_application(name: str, args: list[str] | None = None) -> dict[str, Any]:
    """Launch a desktop application by name."""
    args = args or []
    if IS_WINDOWS:
        aliases = {
            "chrome": "chrome.exe",
            "edge": "msedge.exe",
            "notepad": "notepad.exe",
            "vscode": "code.cmd",
            "code": "code.cmd",
            "explorer": "explorer.exe",
            "calc": "calc.exe",
            "terminal": "wt.exe",
            "powershell": "powershell.exe",
            "cmd": "cmd.exe",
            "word": "winword.exe",
            "excel": "excel.exe",
            "powerpoint": "powerpnt.exe",
        }
        target = aliases.get(name.lower().strip(), name)
        try:
            proc = await asyncio.create_subprocess_exec(
                "cmd",
                "/c",
                "start",
                "",
                target,
                *args,
                stdout=asyncio.subprocess.DEVNULL,
                stderr=asyncio.subprocess.PIPE,
            )
        except FileNotFoundError as exc:
            return {"ok": False, "error": f"Could not launch {name}: {exc}"}
        await asyncio.sleep(0.5)
        return {"ok": True, "launched": target, "pid": proc.pid}
    command = " ".join([shlex_quote(name), *args]) if args else shlex_quote(name)
    return await run_command(f"nohup {command} >/dev/null 2>&1 & echo started")


def shlex_quote(value: str) -> str:
    import shlex

    return shlex.quote(value)


async def close_application(name: str) -> dict[str, Any]:
    if IS_WINDOWS:
        return await run_command(
            f"Get-Process -Name '{name}' -ErrorAction SilentlyContinue | Stop-Process -Force"
        )
    return await run_command(f"pkill -f {shlex_quote(name)}")


def which(binary: str) -> str | None:
    return shutil.which(binary)
