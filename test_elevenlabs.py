from __future__ import annotations

import httpx
import pytest

from khanai.config import save_settings
from khanai.voice import elevenlabs


@pytest.fixture(autouse=True)
def _clear_key():
    save_settings({"elevenlabs_api_key": ""})
    yield
    save_settings({"elevenlabs_api_key": ""})


def _mock_client(monkeypatch, handler):
    original = httpx.AsyncClient

    def patched(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return original(*args, **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", patched)


async def test_voices_from_api(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/voices"
        return httpx.Response(
            200,
            json={
                "voices": [
                    {
                        "voice_id": "v1",
                        "name": "Rachel",
                        "labels": {"accent": "american", "description": "calm"},
                    }
                ]
            },
        )

    _mock_client(monkeypatch, handler)
    save_settings({"elevenlabs_api_key": "SI_test_key"})
    result = await elevenlabs.list_voices()
    assert result["ok"] is True
    assert result["source"] == "api"
    assert result["voices"][0]["id"] == "v1"


async def test_voices_fall_back_to_presets_without_key():
    result = await elevenlabs.list_voices()
    assert result["source"] == "presets"
    assert len(result["voices"]) == len(elevenlabs.VOICE_PRESETS)


async def test_synthesize_returns_audio(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/text-to-speech/v1"
        payload = request.read()
        assert b"model_id" in payload
        assert b"voice_settings" in payload
        return httpx.Response(
            200, content=b"ID3fake-mp3", headers={"content-type": "audio/mpeg"}
        )

    _mock_client(monkeypatch, handler)
    save_settings({"elevenlabs_api_key": "SI_test_key"})
    result = await elevenlabs.synthesize("hello", "v1")
    assert result["ok"] is True
    assert result["content_type"] == "audio/mpeg"
    assert result["bytes"] == len(b"ID3fake-mp3")
    assert result["voice_id"] == "v1"


async def test_transcribe_sends_model_id(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/speech-to-text"
        body = request.read()
        assert b"model_id" in body
        return httpx.Response(200, json={"text": "list the files"})

    _mock_client(monkeypatch, handler)
    save_settings({"elevenlabs_api_key": "SI_test_key"})
    result = await elevenlabs.transcribe(b"fakeaudio")
    assert result == {"ok": True, "text": "list the files"}


async def test_test_connection(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"voices": [{}, {}]})

    _mock_client(monkeypatch, handler)
    save_settings({"elevenlabs_api_key": "SI_test_key"})
    result = await elevenlabs.test_connection()
    assert result["ok"] is True
    assert result["voices"] == 2


async def test_synthesize_without_key_fails_cleanly():
    result = await elevenlabs.synthesize("hello")
    assert result["ok"] is False
    assert "not configured" in result["error"]


async def test_transcribe_without_key_fails_cleanly():
    result = await elevenlabs.transcribe(b"audio")
    assert result["ok"] is False
    assert "not configured" in result["error"]


async def test_api_error_is_reported(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"detail": "invalid"})

    _mock_client(monkeypatch, handler)
    save_settings({"elevenlabs_api_key": "SI_bad_key"})
    result = await elevenlabs.test_connection()
    assert result["ok"] is False
    assert "401" in result["error"]
