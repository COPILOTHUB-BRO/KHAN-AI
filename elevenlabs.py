"""ElevenLabs voice engine.

Provides cloud text-to-speech and speech-to-text used by KHAN AI.

* TTS: POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}
* STT: POST https://api.elevenlabs.io/v1/speech-to-text
"""

from __future__ import annotations

import asyncio
from typing import Any

import httpx

from ..config import get_settings

BASE_URL = "https://api.elevenlabs.io/v1"

# Curated voices that sound natural for a professional assistant.
VOICE_PRESETS: list[dict[str, str]] = [
    {"id": "21m00Tcm4TlvDq8ikWAM", "name": "Rachel", "accent": "US female", "tone": "calm, professional"},
    {"id": "EXAVITQu4vr4xnSDxMaL", "name": "Sarah", "accent": "US female", "tone": "news, confident"},
    {"id": "TxGEqnHWrfWFTfGW9XjX", "name": "Josh", "accent": "US male", "tone": "deep, authoritative"},
    {"id": "pNInz6obpgDQGcFmaJgB", "name": "Adam", "accent": "US male", "tone": "narration"},
    {"id": "MF3mGyEYCl7XYWbV9V6O", "name": "Elli", "accent": "US female", "tone": "young, friendly"},
    {"id": "AZnzlk1XvdvUeBnXmlld", "name": "Domi", "accent": "US female", "tone": "energetic"},
    {"id": "VR6AewLTigWG4xSOukaG", "name": "Arnold", "accent": "US male", "tone": "cinematic"},
    {"id": "yoZ06aMxZJJ28mfd3POQ", "name": "Sam", "accent": "UK male", "tone": "assistant"},
]


def api_key() -> str:
    return str(get_settings().get("elevenlabs_api_key") or "")


def is_configured() -> bool:
    return bool(api_key())


def status() -> dict[str, Any]:
    settings = get_settings()
    return {
        "configured": is_configured(),
        "voice_id": str(settings.get("elevenlabs_voice_id") or VOICE_PRESETS[0]["id"]),
        "model": str(settings.get("elevenlabs_model") or "eleven_multilingual_v2"),
        "stt_model": str(settings.get("elevenlabs_stt_model") or "scribe_v1"),
        "engine": str(settings.get("tts_engine") or "elevenlabs"),
        "voices": VOICE_PRESETS,
        "voice_hint": (
            f"{api_key()[:4]}...{api_key()[-4:]}" if is_configured() else ""
        ),
    }


async def synthesize(text: str, voice_id: str | None = None, model: str | None = None) -> dict[str, Any]:
    """Return synthesized audio bytes and metadata."""
    key = api_key()
    if not key:
        return {"ok": False, "error": "ElevenLabs API key is not configured"}
    settings = get_settings()
    voice = voice_id or str(settings.get("elevenlabs_voice_id") or VOICE_PRESETS[0]["id"])
    chosen_model = model or str(settings.get("elevenlabs_model") or "eleven_multilingual_v2")
    payload = {
        "text": text,
        "model_id": chosen_model,
        "voice_settings": {
            "stability": 0.45,
            "similarity_boost": 0.8,
            "style": 0.25,
            "use_speaker_boost": True,
        },
    }
    headers = {"xi-api-key": key, "Content-Type": "application/json", "Accept": "audio/mpeg"}
    try:
        async with httpx.AsyncClient(timeout=90) as client:
            resp = await client.post(
                f"{BASE_URL}/text-to-speech/{voice}", json=payload, headers=headers
            )
    except Exception as exc:
        return {"ok": False, "error": f"ElevenLabs request failed: {exc}"}
    if resp.status_code >= 400:
        return {
            "ok": False,
            "error": f"ElevenLabs error {resp.status_code}: {resp.text[:300]}",
        }
    return {
        "ok": True,
        "audio": resp.content,
        "content_type": resp.headers.get("content-type", "audio/mpeg"),
        "bytes": len(resp.content),
        "voice_id": voice,
        "model": chosen_model,
    }


async def transcribe(audio: bytes, filename: str = "capture.webm") -> dict[str, Any]:
    """Transcribe recorded audio bytes to text."""
    key = api_key()
    if not key:
        return {"ok": False, "error": "ElevenLabs API key is not configured"}
    settings = get_settings()
    model = str(settings.get("elevenlabs_stt_model") or "scribe_v1")
    headers = {"xi-api-key": key}
    files = {"file": (filename, audio, "application/octet-stream")}
    # ElevenLabs expects `model_id` on the current STT endpoint; `model` is the
    # legacy name and is sent as well so both API generations accept the request.
    data = {"model_id": model, "model": model}
    try:
        async with httpx.AsyncClient(timeout=120) as client:
            resp = await client.post(f"{BASE_URL}/speech-to-text", files=files, data=data, headers=headers)
    except Exception as exc:
        return {"ok": False, "error": f"ElevenLabs STT failed: {exc}"}
    if resp.status_code >= 400:
        return {"ok": False, "error": f"ElevenLabs error {resp.status_code}: {resp.text[:300]}"}
    payload = resp.json()
    return {"ok": True, "text": payload.get("text", "").strip()}


async def list_voices() -> dict[str, Any]:
    """Live voice list from ElevenLabs, falling back to presets."""
    key = api_key()
    if not key:
        return {"ok": True, "voices": VOICE_PRESETS, "source": "presets"}
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            resp = await client.get(f"{BASE_URL}/voices", headers={"xi-api-key": key})
        if resp.status_code >= 400:
            return {"ok": True, "voices": VOICE_PRESETS, "source": "presets"}
        payload = resp.json()
        voices = []
        for item in payload.get("voices", []):
            voices.append(
                {
                    "id": item.get("voice_id"),
                    "name": item.get("name"),
                    "accent": item.get("labels", {}).get("accent", ""),
                    "tone": item.get("labels", {}).get("description", ""),
                }
            )
        return {"ok": True, "voices": voices or VOICE_PRESETS, "source": "api"}
    except Exception as exc:
        return {"ok": True, "voices": VOICE_PRESETS, "source": "presets", "note": str(exc)}


async def test_connection() -> dict[str, Any]:
    key = api_key()
    if not key:
        return {"ok": False, "error": "No ElevenLabs API key configured"}
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            resp = await client.get(f"{BASE_URL}/voices", headers={"xi-api-key": key})
        if resp.status_code >= 400:
            return {"ok": False, "error": f"ElevenLabs error {resp.status_code}: {resp.text[:200]}"}
        count = len(resp.json().get("voices", []))
        return {"ok": True, "voices": count, "message": "ElevenLabs key is valid"}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}
