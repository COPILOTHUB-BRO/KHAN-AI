"""Windows desktop control: mouse, keyboard, screenshots, windows.

The Windows-only pieces (pywin32 / uiautomation / pyautogui) are imported
lazily so the module loads on any platform. Every call reports clearly when the
platform or an optional dependency is missing instead of pretending to work.
"""

from __future__ import annotations

import base64
import io
import os
import platform
import shutil
import subprocess
from typing import Any

IS_WINDOWS = platform.system() == "Windows"

DESKTOP_CONTROL_ENABLED = os.environ.get("KHANAI_ALLOW_DESKTOP_CONTROL", "1") not in (
    "0",
    "false",
    "False",
)


def _require_desktop() -> str | None:
    if not IS_WINDOWS:
        return "Desktop control is only available on Windows."
    if not DESKTOP_CONTROL_ENABLED:
        return "Desktop control is disabled (KHANAI_ALLOW_DESKTOP_CONTROL=0)."
    return None


def _pyautogui():
    try:
        import pyautogui  # type: ignore

        pyautogui.FAILSAFE = True
        return pyautogui
    except Exception:
        return None


# --------------------------------------------------------------------------- mouse & keyboard


async def click(x: int | None = None, y: int | None = None, button: str = "left", clicks: int = 1) -> dict[str, Any]:
    guard = _require_desktop()
    if guard:
        return {"ok": False, "error": guard}
    pag = _pyautogui()
    if pag is None:
        return {"ok": False, "error": "pyautogui is not installed (pip install pyautogui)"}
    try:
        if x is None or y is None:
            pag.click(button=button, clicks=clicks)
        else:
            pag.click(x=x, y=y, button=button, clicks=clicks)
        return {"ok": True, "action": "click", "x": x, "y": y, "button": button}
    except Exception as exc:
        return {"ok": False, "error": f"Click failed: {exc}"}


async def move_mouse(x: int, y: int, duration: float = 0.3) -> dict[str, Any]:
    guard = _require_desktop()
    if guard:
        return {"ok": False, "error": guard}
    pag = _pyautogui()
    if pag is None:
        return {"ok": False, "error": "pyautogui is not installed"}
    try:
        pag.moveTo(x, y, duration=duration)
        return {"ok": True, "x": x, "y": y}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


async def type_text(text: str, interval: float = 0.01) -> dict[str, Any]:
    guard = _require_desktop()
    if guard:
        return {"ok": False, "error": guard}
    pag = _pyautogui()
    if pag is None:
        return {"ok": False, "error": "pyautogui is not installed"}
    try:
        pag.write(text, interval=interval)
        return {"ok": True, "typed": len(text)}
    except Exception as exc:
        return {"ok": False, "error": f"Typing failed: {exc}"}


async def press_key(key: str, presses: int = 1) -> dict[str, Any]:
    guard = _require_desktop()
    if guard:
        return {"ok": False, "error": guard}
    pag = _pyautogui()
    if pag is None:
        return {"ok": False, "error": "pyautogui is not installed"}
    try:
        pag.press(key, presses=presses)
        return {"ok": True, "key": key, "presses": presses}
    except Exception as exc:
        return {"ok": False, "error": f"Key press failed: {exc}"}


async def hotkey(*keys: str) -> dict[str, Any]:
    guard = _require_desktop()
    if guard:
        return {"ok": False, "error": guard}
    pag = _pyautogui()
    if pag is None:
        return {"ok": False, "error": "pyautogui is not installed"}
    try:
        pag.hotkey(*keys)
        return {"ok": True, "keys": list(keys)}
    except Exception as exc:
        return {"ok": False, "error": f"Hotkey failed: {exc}"}


async def scroll(amount: int) -> dict[str, Any]:
    guard = _require_desktop()
    if guard:
        return {"ok": False, "error": guard}
    pag = _pyautogui()
    if pag is None:
        return {"ok": False, "error": "pyautogui is not installed"}
    try:
        pag.scroll(amount)
        return {"ok": True, "amount": amount}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


# --------------------------------------------------------------------------- screen


async def screenshot(path: str | None = None, region: list[int] | None = None) -> dict[str, Any]:
    guard = _require_desktop()
    if guard:
        return {"ok": False, "error": guard}
    pag = _pyautogui()
    if pag is None:
        return {"ok": False, "error": "pyautogui is not installed"}
    target = path or os.path.join(os.path.expanduser("~"), "khanai_screenshot.png")
    try:
        image = pag.screenshot(region=tuple(region) if region else None)
        image.save(target)
        return {"ok": True, "path": target, "size": list(image.size)}
    except Exception as exc:
        return {"ok": False, "error": f"Screenshot failed: {exc}"}


async def screen_size() -> dict[str, Any]:
    guard = _require_desktop()
    if guard:
        return {"ok": False, "error": guard}
    pag = _pyautogui()
    if pag is None:
        return {"ok": False, "error": "pyautogui is not installed"}
    try:
        size = pag.size()
        return {"ok": True, "width": size[0], "height": size[1]}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


async def screen_text(path: str | None = None) -> dict[str, Any]:
    """OCR the current screen. Requires an OCR engine (pytesseract + tesseract)."""
    guard = _require_desktop()
    if guard:
        return {"ok": False, "error": guard}
    shot = await screenshot(path)
    if not shot.get("ok"):
        return shot
    try:
        import pytesseract  # type: ignore
        from PIL import Image  # type: ignore
    except Exception:
        return {
            "ok": False,
            "error": "OCR needs pytesseract and Pillow (pip install pytesseract pillow) plus the Tesseract binary",
            "screenshot": shot.get("path"),
        }
    try:
        text = pytesseract.image_to_string(Image.open(shot["path"]))
        return {"ok": True, "text": text[:20000], "screenshot": shot["path"]}
    except Exception as exc:
        return {"ok": False, "error": f"OCR failed: {exc}", "screenshot": shot.get("path")}


# --------------------------------------------------------------------------- windows


async def list_windows() -> dict[str, Any]:
    """List visible top-level windows with their titles."""
    if not IS_WINDOWS:
        return {"ok": False, "error": "Window listing is only available on Windows."}
    try:
        import win32gui  # type: ignore

        windows = []

        def callback(hwnd, _):
            if win32gui.IsWindowVisible(hwnd):
                title = win32gui.GetWindowText(hwnd)
                if title:
                    rect = win32gui.GetWindowRect(hwnd)
                    windows.append(
                        {
                            "handle": hwnd,
                            "title": title,
                            "rect": list(rect),
                            "active": hwnd == win32gui.GetForegroundWindow(),
                        }
                    )

        win32gui.EnumWindows(callback, None)
        return {"ok": True, "windows": windows, "count": len(windows)}
    except Exception as exc:
        return {"ok": False, "error": f"pywin32 is required for window listing: {exc}"}


async def focus_window(title: str) -> dict[str, Any]:
    if not IS_WINDOWS:
        return {"ok": False, "error": "Window focus is only available on Windows."}
    try:
        import win32gui  # type: ignore
        import win32con  # type: ignore

        found = {}

        def callback(hwnd, _):
            if title.lower() in win32gui.GetWindowText(hwnd).lower():
                found["hwnd"] = hwnd

        win32gui.EnumWindows(callback, None)
        if "hwnd" not in found:
            return {"ok": False, "error": f"No window matching '{title}'"}
        win32gui.ShowWindow(found["hwnd"], win32con.SW_RESTORE)
        win32gui.SetForegroundWindow(found["hwnd"])
        return {"ok": True, "title": win32gui.GetWindowText(found["hwnd"])}
    except Exception as exc:
        return {"ok": False, "error": f"Focus failed: {exc}"}


async def read_screen_text() -> dict[str, Any]:
    """Read visible text via Windows UI Automation when available."""
    if not IS_WINDOWS:
        return {"ok": False, "error": "UI Automation is only available on Windows."}
    try:
        import uiautomation as auto  # type: ignore
    except Exception:
        return {
            "ok": False,
            "error": "uiautomation is not installed (pip install uiautomation)",
        }
    try:
        control = auto.ControlFromHandle(auto.GetForegroundControl().NativeWindowHandle)
        texts = []
        for child in control.GetChildren():
            name = child.Name
            if name:
                texts.append(name)
        return {"ok": True, "elements": texts[:200], "count": len(texts)}
    except Exception as exc:
        return {"ok": False, "error": f"UI Automation read failed: {exc}"}


def desktop_available() -> dict[str, Any]:
    return {
        "platform": platform.system(),
        "windows": IS_WINDOWS,
        "enabled": DESKTOP_CONTROL_ENABLED,
        "pyautogui": _pyautogui() is not None,
        "playwright": shutil.which("playwright") is not None,
    }
