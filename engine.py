"""Voice engine: speech-to-text, text-to-speech, wake word.

Backends are optional and degrade gracefully:
- STT: `speech_recognition` (Google Web Speech / Sphinx) or the browser's
  Web Speech API exposed by the UI.
- TTS: `pyttsx3` (Windows SAPI), `gtts` + OS playback, or the browser's
  SpeechSynthesis API.
"""

from __future__ import annotations

import asyncio
import platform
import shutil
import subprocess
import sys
from typing import Any

IS_WINDOWS = platform.system() == "Windows"

try:  # optional
    import pyttsx3  # type: ignore
except Exception:  # pragma: no cover
    pyttsx3 = None  # type: ignore

try:  # optional
    import speech_recognition as sr  # type: ignore
except Exception:  # pragma: no cover
    sr = None  # type: ignore


def voice_status() -> dict[str, Any]:
    from . import edge_tts, elevenlabs, gemini

    status = {
        "stt_available": sr is not None or elevenlabs.is_configured() or gemini.is_configured(),
        "native_stt": sr is not None,
        "gemini_stt": gemini.is_configured(),
        "tts_available": (
            pyttsx3 is not None
            or elevenlabs.is_configured()
            or gemini.is_configured()
            or edge_tts.is_configured()
            or _has_browser_tts()
        ),
        "wake_word_supported": sr is not None,
        "platform": platform.system(),
        "notes": (
            "Browser speech APIs are always available from the KHAN AI UI."
            if sr is None
            else "Native recognition engine detected."
        ),
    }
    status.update({"elevenlabs": elevenlabs.status()})
    status.update({"edge": edge_tts.status()})
    status.update({"gemini": gemini.status()})
    # Flatten the ElevenLabs fields so the UI can read them directly.
    status.update(elevenlabs.status())
    status["active_engine"] = resolve_tts_engine()
    return status


def resolve_tts_engine(requested: str | None = None) -> str:
    """Decide which TTS engine to use.

    Explicit request wins, then the saved setting, then Google AI Studio when a
    key is configured, then ElevenLabs, otherwise the free key-less Edge
    neural voices.
    """
    from . import edge_tts, elevenlabs, gemini

    if requested in {"edge", "elevenlabs", "gemini"}:
        if requested == "elevenlabs" and not elevenlabs.is_configured():
            return _fallback_engine(("edge", edge_tts), ("gemini", gemini))
        if requested == "gemini" and not gemini.is_configured():
            return _fallback_engine(("edge", edge_tts), ("elevenlabs", elevenlabs))
        if requested == "edge" and not edge_tts.is_configured():
            return _fallback_engine(("gemini", gemini), ("elevenlabs", elevenlabs))
        return requested
    try:
        from ..config import get_settings

        saved = str(get_settings().get("tts_engine") or "").lower()
    except Exception:
        saved = ""
    if saved == "gemini":
        return "gemini" if gemini.is_configured() else _fallback_engine(("edge", edge_tts), ("elevenlabs", elevenlabs))
    if saved == "elevenlabs":
        return "elevenlabs" if elevenlabs.is_configured() else _fallback_engine(("edge", edge_tts), ("gemini", gemini))
    if saved == "edge":
        if edge_tts.is_configured():
            return "edge"
        return _fallback_engine(("gemini", gemini), ("elevenlabs", elevenlabs))
    if gemini.is_configured():
        return "gemini"
    if elevenlabs.is_configured():
        return "elevenlabs"
    return "edge"


def resolve_stt_engine(requested: str | None = None) -> str:
    """Which speech-to-text backend should transcribe recorded audio."""
    from . import elevenlabs, gemini

    if requested in {"gemini", "elevenlabs"}:
        if requested == "gemini":
            return "gemini" if gemini.is_configured() else _fallback_engine(
                ("elevenlabs", elevenlabs)
            )
        return "elevenlabs" if elevenlabs.is_configured() else _fallback_engine(
            ("gemini", gemini)
        )
    if gemini.is_configured():
        return "gemini"
    if elevenlabs.is_configured():
        return "elevenlabs"
    return "browser"


def _fallback_engine(*candidates: tuple[str, Any]) -> str:
    """First configured engine from the given (name, module) pairs, else Edge."""
    for name, module in candidates:
        try:
            if module.is_configured():
                return name
        except Exception:
            continue
    return "edge"


def _has_browser_tts() -> bool:
    return True


def speak(text: str, enabled: bool = True) -> dict[str, Any]:
    """Speak text locally. Returns a status dict (UI also does browser TTS)."""
    if not enabled or not text.strip():
        return {"ok": True, "skipped": True}
    from . import edge_tts

    if edge_tts.is_configured():
        result = edge_tts.play(text)
        if result.get("ok"):
            return result
    if pyttsx3 is not None:
        try:
            engine = pyttsx3.init()
            engine.say(text)
            engine.runAndWait()
            return {"ok": True, "engine": "pyttsx3"}
        except Exception as exc:
            return {"ok": False, "error": f"pyttsx3 failed: {exc}"}
    if IS_WINDOWS:
        command = (
            "Add-Type -AssemblyName System.Speech; "
            f"(New-Object System.Speech.Synthesis.SpeechSynthesizer).Speak({text!r})"
        )
        try:
            subprocess.run(
                ["powershell", "-NoProfile", "-Command", command],
                check=False,
                capture_output=True,
                timeout=120,
            )
            return {"ok": True, "engine": "sapi"}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}
    for binary in ("espeak", "say"):
        if shutil.which(binary):
            subprocess.run([binary, text], check=False, capture_output=True, timeout=120)
            return {"ok": True, "engine": binary}
    return {"ok": False, "error": "No local TTS engine available"}


async def aspeak(text: str, enabled: bool = True) -> dict[str, Any]:
    return await asyncio.to_thread(speak, text, enabled)


def listen_once(timeout: int = 8, language: str = "en-US") -> dict[str, Any]:
    """Capture one utterance from the microphone. Requires a mic + STT engine."""
    if sr is None:
        return {
            "ok": False,
            "error": "speech_recognition is not installed (pip install SpeechRecognition pyaudio)",
        }
    recognizer = sr.Recognizer()
    try:
        with sr.Microphone() as source:
            recognizer.adjust_for_ambient_noise(source, duration=0.5)
            audio = recognizer.listen(source, timeout=timeout, phrase_time_limit=12)
    except Exception as exc:
        return {"ok": False, "error": f"Microphone error: {exc}"}
    try:
        text = recognizer.recognize_google(audio, language=language)
    except sr.UnknownValueError:
        return {"ok": False, "error": "Could not understand audio"}
    except sr.RequestError as exc:
        return {"ok": False, "error": f"Recognition service error: {exc}"}
    return {"ok": True, "text": text}


async def alisten_once(timeout: int = 8, language: str = "en-US") -> dict[str, Any]:
    return await asyncio.to_thread(listen_once, timeout, language)
