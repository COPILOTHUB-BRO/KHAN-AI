"""Tests for the free, key-less Edge TTS voice engine."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from khanai.voice import edge_tts  # noqa: E402
from khanai.voice.engine import resolve_tts_engine  # noqa: E402


def test_edge_tts_installed() -> None:
    assert edge_tts.is_configured() is True


def test_edge_needs_no_key() -> None:
    status = edge_tts.status()
    assert status["needs_key"] is False
    assert status["free"] is True
    assert status["configured"] is True


def test_voice_presets_present() -> None:
    assert len(edge_tts.VOICE_PRESETS) >= 5
    assert all("id" in v and "name" in v for v in edge_tts.VOICE_PRESETS)


def test_default_voice_is_valid() -> None:
    assert edge_tts.DEFAULT_VOICE.endswith("Neural")


def test_rate_conversion() -> None:
    from khanai.config import get_settings

    settings = dict(get_settings().values)
    settings["tts_rate"] = 150
    assert edge_tts._rate(settings) == "+0%"
    settings["tts_rate"] = 300
    assert edge_tts._rate(settings) == "+100%"
    settings["tts_rate"] = 0
    assert edge_tts._rate(settings) == "-50%"


def test_resolve_engine_prefers_edge_without_elevenlabs_key() -> None:
    assert resolve_tts_engine("edge") == "edge"


def test_resolve_engine_falls_back_when_elevenlabs_missing() -> None:
    # No ElevenLabs key is configured in the test environment.
    assert resolve_tts_engine("elevenlabs") == "edge"


@pytest.mark.asyncio
async def test_synthesize_returns_audio() -> None:
    result = await edge_tts.synthesize("Khan AI voice link online.")
    assert result["ok"] is True
    assert result["bytes"] > 1000
    assert result["content_type"] == "audio/mpeg"
    assert result["engine"] == "edge"


@pytest.mark.asyncio
async def test_synthesize_empty_text_fails() -> None:
    result = await edge_tts.synthesize("   ")
    assert result["ok"] is False


@pytest.mark.asyncio
async def test_list_voices_returns_voices() -> None:
    result = await edge_tts.list_voices("en")
    assert result["ok"] is True
    assert len(result["voices"]) > 5


@pytest.mark.asyncio
async def test_test_connection() -> None:
    result = await edge_tts.test_connection()
    assert result["ok"] is True
    assert result["bytes"] > 0
