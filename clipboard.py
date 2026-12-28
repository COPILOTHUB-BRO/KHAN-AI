"""Clipboard access.

Clipboard control is OS dependent, so every failure is reported honestly
instead of pretending the copy worked.
"""

from __future__ import annotations

import platform
import shutil
import subprocess
import sys
from typing import Any


def _run(cmd: list[str], stdin: str | None = None) -> tuple[int, str, str]:
    proc = subprocess.run(cmd, input=stdin, capture_output=True, text=True, timeout=10)
    return proc.returncode, proc.stdout, proc.stderr


def read_clipboard() -> dict[str, Any]:
    """Return the current clipboard text."""
    try:
        import pyperclip  # type: ignore

        text = pyperclip.paste()
        return {"ok": True, "text": text, "engine": "pyperclip"}
    except Exception:
        pass

    system = platform.system()
    try:
        if system == "Darwin":
            code, out, _ = _run(["pbpaste"])
            if code == 0:
                return {"ok": True, "text": out, "engine": "pbpaste"}
        elif system == "Windows":
            code, out, _ = _run(["powershell", "-NoProfile", "-Command", "Get-Clipboard"])
            if code == 0:
                return {"ok": True, "text": out.strip(), "engine": "powershell"}
        else:
            if shutil.which("xclip"):
                code, out, _ = _run(["xclip", "-selection", "clipboard", "-o"])
                if code == 0:
                    return {"ok": True, "text": out, "engine": "xclip"}
            if shutil.which("wl-paste"):
                code, out, _ = _run(["wl-paste", "-n"])
                if code == 0:
                    return {"ok": True, "text": out, "engine": "wl-paste"}
            if shutil.which("xsel"):
                code, out, _ = _run(["xsel", "--clipboard", "--output"])
                if code == 0:
                    return {"ok": True, "text": out, "engine": "xsel"}
    except Exception as exc:
        return {"ok": False, "error": f"Clipboard read failed: {exc}"}

    return {
        "ok": False,
        "error": (
            "Clipboard access is not available on this system. "
            "Install pyperclip or xclip, or run the KHAN AI core on the desktop "
            "machine where the clipboard lives."
        ),
    }


def write_clipboard(text: str) -> dict[str, Any]:
    """Put text on the clipboard."""
    if text is None:
        return {"ok": False, "error": "No text supplied"}
    payload = str(text)

    try:
        import pyperclip  # type: ignore

        pyperclip.copy(payload)
        return {"ok": True, "length": len(payload), "engine": "pyperclip"}
    except Exception:
        pass

    system = platform.system()
    try:
        if system == "Darwin":
            code, _, err = _run(["pbcopy"], stdin=payload)
            if code == 0:
                return {"ok": True, "length": len(payload), "engine": "pbcopy"}
            return {"ok": False, "error": err.strip() or "pbcopy failed"}
        if system == "Windows":
            code, _, err = _run(
                ["powershell", "-NoProfile", "-Command", "$input | Set-Clipboard"], stdin=payload
            )
            if code == 0:
                return {"ok": True, "length": len(payload), "engine": "powershell"}
            return {"ok": False, "error": err.strip() or "Set-Clipboard failed"}
        if shutil.which("xclip"):
            code, _, err = _run(["xclip", "-selection", "clipboard"], stdin=payload)
            if code == 0:
                return {"ok": True, "length": len(payload), "engine": "xclip"}
        if shutil.which("wl-copy"):
            code, _, err = _run(["wl-copy"], stdin=payload)
            if code == 0:
                return {"ok": True, "length": len(payload), "engine": "wl-copy"}
        if shutil.which("xsel"):
            code, _, err = _run(["xsel", "--clipboard", "--input"], stdin=payload)
            if code == 0:
                return {"ok": True, "length": len(payload), "engine": "xsel"}
    except Exception as exc:
        return {"ok": False, "error": f"Clipboard write failed: {exc}"}

    return {
        "ok": False,
        "error": (
            "Clipboard write is not available on this system"
            f" ({sys.platform}). Install pyperclip, or run the KHAN AI core on the "
            "desktop machine."
        ),
    }
