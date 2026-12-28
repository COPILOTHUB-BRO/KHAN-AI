"""Google Gemini (AI Studio) voice engine.

Uses a Google AI Studio key for both directions of speech:

* TTS: ``models/gemini-*-tts:generateContent`` with ``responseModalities:
  ["AUDIO"]`` - returns 24 kHz PCM which is wrapped into a WAV container so
  browsers can play it directly.
* STT: ``models/gemini-*-transcribe:generateContent`` with the captured audio
  inlined as base64, which returns the spoken text.

The key is read from the KHAN AI settings store (or ``KHANAI_GEMINI_API_KEY``)
and never hardcoded.
"""

from __future__ import annotations

import base64
import struct
from typing import Any

import httpx

from ..config import get_settings, google_api_key

BASE_URL = "https://generativelanguage.googleapis.com/v1beta"

DEFAULT_TTS_MODEL = "gemini-2.5-flash-preview-tts"
DEFAULT_STT_MODEL = "gemini-3.5-transcribe"

# Prebuilt Gemini TTS voices (single-speaker).
VOICE_PRESETS: list[dict[str, str]] = [
    {"id": "Kore", "name": "Kore", "accent": "neutral", "tone": "firm, assistant"},
    {"id": "Puck", "name": "Puck", "accent": "neutral", "tone": "upbeat, quick"},
    {"id": "Charon", "name": "Charon", "accent": "neutral", "tone": "deep, narration"},
    {"id": "Fenrir", "name": "Fenrir", "accent": "neutral", "tone": "growly, powerful"},
    {"id": "Aoede", "name": "Aoede", "accent": "neutral", "tone": "smooth, calm"},
    {"id": "Leda", "name": "Leda", "accent": "neutral", "tone": "youthful, warm"},
    {"id": "Orus", "name": "Orus", "accent": "neutral", "tone": "steady, deep"},
    {"id": "Zephyr", "name": "Zephyr", "accent": "neutral", "tone": "bright, crisp"},
    {"id": "Vindemiatrix", "name": "Vindemiatrix", "accent": "neutral", "tone": "calm, precise"},
    {"id": "Sadaltager", "name": "Sadaltager", "accent": "neutral", "tone": "measured, news"},
]


def api_key() -> str:
    return google_api_key()


def is_configured() -> bool:
    return bool(api_key())


def status() -> dict[str, Any]:
    settings = get_settings()
    key = api_key()
    return {
        "configured": is_configured(),
        "engine": "gemini",
        "provider": "google-ai-studio",
        "voice_id": str(settings.get("gemini_voice_id") or VOICE_PRESETS[0]["id"]),
        "model": str(settings.get("gemini_tts_model") or DEFAULT_TTS_MODEL),
        "stt_model": str(settings.get("gemini_stt_model") or DEFAULT_STT_MODEL),
        "voices": VOICE_PRESETS,
        "voice_hint": f"{key[:4]}...{key[-4:]}" if key else "",
    }


def _headers() -> dict[str, str]:
    return {"x-goog-api-key": api_key(), "Content-Type": "application/json"}


def pcm_to_wav(pcm: bytes, sample_rate: int = 24000, channels: int = 1, bits: int = 16) -> bytes:
    """Wrap raw PCM (as returned by Gemini) into a RIFF/WAVE container."""
    byte_rate = sample_rate * channels * bits // 8
    block_align = channels * bits // 8
    header = b"RIFF"
    header += struct.pack("<I", 36 + len(pcm))
    header += b"WAVEfmt "
    header += struct.pack("<IHHIIHH", 16, 1, channels, sample_rate, byte_rate, block_align, bits)
    header += b"data" + struct.pack("<I", len(pcm))
    return header + pcm


def _sample_rate(mime_type: str) -> int:
    for part in str(mime_type or "").split(";"):
        part = part.strip()
        if part.startswith("rate="):
            try:
                return int(part.split("=", 1)[1])
            except ValueError:
                break
    return 24000


async def synthesize(
    text: str, voice: str | None = None, model: str | None = None
) -> dict[str, Any]:
    """Synthesize text into a WAV file with a Gemini prebuilt voice."""
    if not is_configured():
        return {"ok": False, "error": "Google AI Studio key is not configured"}
    if not text.strip():
        return {"ok": False, "error": "Nothing to speak"}
    settings = get_settings()
    chosen_voice = voice or str(settings.get("gemini_voice_id") or VOICE_PRESETS[0]["id"])
    chosen_model = model or str(settings.get("gemini_tts_model") or DEFAULT_TTS_MODEL)
    payload = {
        "contents": [{"parts": [{"text": text}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": chosen_voice}}
            },
        },
    }
    try:
        async with httpx.AsyncClient(timeout=120) as client:
            resp = await client.post(
                f"{BASE_URL}/models/{chosen_model}:generateContent",
                json=payload,
                headers=_headers(),
            )
    except Exception as exc:
        return {"ok": False, "error": f"Gemini TTS request failed: {exc}"}
    if resp.status_code >= 400:
        return {"ok": False, "error": f"Gemini error {resp.status_code}: {resp.text[:300]}"}
    try:
        data = resp.json()
    except Exception as exc:
        return {"ok": False, "error": f"Gemini returned invalid JSON: {exc}"}
    pcm = b""
    mime = "audio/L16;codec=pcm;rate=24000"
    for candidate in data.get("candidates", []):
        for part in candidate.get("content", {}).get("parts", []):
            inline = part.get("inlineData") or part.get("inline_data")
            if inline and inline.get("data"):
                pcm = base64.b64decode(inline["data"])
                mime = inline.get("mimeType") or inline.get("mime_type") or mime
    if not pcm:
        return {"ok": False, "error": "Gemini returned no audio"}
    wav = pcm_to_wav(pcm, sample_rate=_sample_rate(mime))
    return {
        "ok": True,
        "audio": wav,
        "content_type": "audio/wav",
        "bytes": len(wav),
        "voice_id": chosen_voice,
        "model": chosen_model,
        "engine": "gemini",
    }


async def transcribe(
    audio: bytes, mime_type: str = "audio/webm", model: str | None = None
) -> dict[str, Any]:
    """Transcribe recorded audio with a Gemini transcribe model."""
    if not is_configured():
        return {"ok": False, "error": "Google AI Studio key is not configured"}
    if not audio:
        return {"ok": False, "error": "No audio received"}
    settings = get_settings()
    chosen_model = model or str(settings.get("gemini_stt_model") or DEFAULT_STT_MODEL)
    payload = {
        "contents": [
            {
                "parts": [
                    {
                        "inline_data": {
                            "mime_type": mime_type or "audio/webm",
                            "data": base64.b64encode(audio).decode("ascii"),
                        }
                    }
                ]
            }
        ]
    }
    try:
        async with httpx.AsyncClient(timeout=180) as client:
            resp = await client.post(
                f"{BASE_URL}/models/{chosen_model}:generateContent",
                json=payload,
                headers=_headers(),
            )
    except Exception as exc:
        return {"ok": False, "error": f"Gemini STT request failed: {exc}"}
    if resp.status_code >= 400:
        return {"ok": False, "error": f"Gemini error {resp.status_code}: {resp.text[:300]}"}
    try:
        data = resp.json()
    except Exception as exc:
        return {"ok": False, "error": f"Gemini returned invalid JSON: {exc}"}
    text = ""
    for candidate in data.get("candidates", []):
        for part in candidate.get("content", {}).get("parts", []):
            chunk = part.get("text")
            if chunk:
                text += chunk
    text = text.strip()
    if not text:
        return {"ok": False, "error": "Gemini returned no text"}
    return {"ok": True, "text": text, "model": chosen_model}


async def list_voices() -> dict[str, Any]:
    return {"ok": True, "voices": VOICE_PRESETS, "source": "presets"}


async def test_connection() -> dict[str, Any]:
    if not is_configured():
        return {"ok": False, "error": "No Google AI Studio key configured"}
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.get(
                f"{BASE_URL}/models", headers={"x-goog-api-key": api_key()}
            )
        if resp.status_code >= 400:
            return {"ok": False, "error": f"Gemini error {resp.status_code}: {resp.text[:200]}"}
        names = [m.get("name", "") for m in resp.json().get("models", [])]
        tts = [n for n in names if "tts" in n]
        stt = [n for n in names if "transcribe" in n]
        return {
            "ok": True,
            "message": "Google AI Studio key is valid",
            "tts_models": tts[:5],
            "stt_models": stt[:5],
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
