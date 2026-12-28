"""Microsoft Edge TTS engine.

Free, key-less neural text-to-speech. No account, no quota counter, no API key
- the same voices the Edge browser uses. This is the default KHAN AI voice
engine because it works out of the box on every machine.

* Voices: GET https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list
* Audio:  websocket endpoint used by the `edge-tts` package
"""

from __future__ import annotations

import asyncio
from typing import Any

try:  # optional dependency
    import edge_tts  # type: ignore
except Exception:  # pragma: no cover
    edge_tts = None  # type: ignore

DEFAULT_VOICE = "en-US-AriaNeural"

# Curated voices that suit a tactical assistant.
VOICE_PRESETS: list[dict[str, str]] = [
    {"id": "en-US-AriaNeural", "name": "Aria", "accent": "US female", "tone": "clear, assistant"},
    {"id": "en-US-GuyNeural", "name": "Guy", "accent": "US male", "tone": "steady, command"},
    {"id": "en-US-JennyNeural", "name": "Jenny", "accent": "US female", "tone": "warm, natural"},
    {"id": "en-US-DavisNeural", "name": "Davis", "accent": "US male", "tone": "deep, narration"},
    {"id": "en-GB-SoniaNeural", "name": "Sonia", "accent": "UK female", "tone": "professional"},
    {"id": "en-IN-NeerjaNeural", "name": "Neerja", "accent": "IN female", "tone": "friendly, bilingual"},
    {"id": "en-IN-PrabhatNeural", "name": "Prabhat", "accent": "IN male", "tone": "conversational"},
    {"id": "en-IN-MadhurNeural", "name": "Madhur", "accent": "IN male", "tone": "news, bilingual"},
]

VOICES_URL = (
    "https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list"
)


def is_configured() -> bool:
    """Edge TTS needs no key - it only needs the package installed."""
    return edge_tts is not None


def status() -> dict[str, Any]:
    from ..config import get_settings

    settings = get_settings()
    voice = str(settings.get("edge_voice") or DEFAULT_VOICE)
    return {
        "configured": is_configured(),
        "engine": "edge",
        "voice": voice,
        "model": "edge-tts",
        "free": True,
        "needs_key": False,
        "voices": VOICE_PRESETS,
        "note": (
            "edge-tts installed - free, key-less neural voices"
            if edge_tts is not None
            else "edge-tts is not installed (pip install edge-tts)"
        ),
    }


def _rate(settings: dict[str, Any]) -> str:
    """Convert the UI rate (words-per-minute) into edge-tts percentage."""
    raw = settings.get("tts_rate")
    try:
        wpm = float(raw) if raw is not None else 175.0
    except (TypeError, ValueError):
        wpm = 175.0
    # edge-tts speaks roughly 150 wpm at +0%, range is -50%..+100%.
    percent = int(round((wpm - 150) / 150 * 100))
    return f"{max(-50, min(100, percent)):+}%"


async def _synthesize_async(text: str, voice: str, rate: str) -> bytes:
    communicate = edge_tts.Communicate(text, voice, rate=rate)
    buffer = bytearray()
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            buffer.extend(chunk["data"])
    return bytes(buffer)


async def synthesize(
    text: str, voice: str | None = None, rate: str | None = None
) -> dict[str, Any]:
    """Synthesize text into MP3 bytes using Microsoft Edge neural voices."""
    if edge_tts is None:
        return {"ok": False, "error": "edge-tts is not installed (pip install edge-tts)"}
    if not text.strip():
        return {"ok": False, "error": "Nothing to speak"}
    from ..config import get_settings

    settings = get_settings()
    chosen_voice = voice or str(settings.get("edge_voice") or DEFAULT_VOICE)
    chosen_rate = rate or _rate(settings)
    try:
        audio = await _synthesize_async(text, chosen_voice, chosen_rate)
    except Exception as exc:
        return {"ok": False, "error": f"Edge TTS failed: {exc}"}
    if not audio:
        return {"ok": False, "error": "Edge TTS returned no audio"}
    return {
        "ok": True,
        "audio": audio,
        "content_type": "audio/mpeg",
        "bytes": len(audio),
        "voice_id": chosen_voice,
        "model": "edge-tts",
        "engine": "edge",
    }


async def list_voices(locale: str = "en") -> dict[str, Any]:
    """Live voice list from Microsoft, falling back to the curated presets."""
    if edge_tts is None:
        return {"ok": False, "error": "edge-tts is not installed", "voices": VOICE_PRESETS}
    try:
        raw = await edge_tts.list_voices()
        voices = [
            {
                "id": item.get("ShortName", ""),
                "name": item.get("ShortName", "").split("-")[-1].replace("Neural", ""),
                "accent": item.get("Locale", ""),
                "tone": item.get("Gender", ""),
            }
            for item in raw
            if item.get("Locale", "").startswith(locale)
        ]
        # Keep the default voice first, then en-US, then alphabetical.
        preferred = [DEFAULT_VOICE, "en-US-AriaNeural", "en-US-GuyNeural"]
        voices.sort(key=lambda v: (preferred.index(v["id"]) if v["id"] in preferred else 99, v["id"]))
        return {
            "ok": True,
            "voices": voices or VOICE_PRESETS,
            "source": "api",
            "total": len(raw),
        }
    except Exception as exc:
        return {"ok": True, "voices": VOICE_PRESETS, "source": "presets", "note": str(exc)}


async def test_connection() -> dict[str, Any]:
    """Synthesize a short clip to prove the engine really works."""
    if edge_tts is None:
        return {"ok": False, "error": "edge-tts is not installed (pip install edge-tts)"}
    result = await synthesize("Khan AI voice link online.")
    if not result.get("ok"):
        return {"ok": False, "error": result.get("error")}
    return {
        "ok": True,
        "bytes": result["bytes"],
        "message": "Edge TTS is working (free, no key required)",
    }


def play(text: str, enabled: bool = True) -> dict[str, Any]:
    """Speak text locally through edge-tts (used by the offline /voice/speak path)."""
    if not enabled or not text.strip():
        return {"ok": True, "skipped": True}
    if edge_tts is None:
        return {"ok": False, "error": "edge-tts is not installed (pip install edge-tts)"}
    try:
        asyncio.run(_synthesize_async(text, DEFAULT_VOICE, "+0%"))
        return {"ok": True, "engine": "edge-tts"}
    except Exception as exc:
        return {"ok": False, "error": f"Edge TTS failed: {exc}"}
