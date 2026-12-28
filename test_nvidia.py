from __future__ import annotations

import httpx
import pytest

from khanai.config import save_settings
from khanai.llm.providers import NvidiaProvider


@pytest.fixture(autouse=True)
def _clear_key():
    save_settings({"nvidia_api_key": ""})
    yield
    save_settings({"nvidia_api_key": ""})


def _mock_client(monkeypatch, handler):
    original = httpx.AsyncClient

    def patched(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return original(*args, **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", patched)


async def test_nvidia_is_the_default_provider():
    from khanai.config import DEFAULT_SETTINGS

    assert DEFAULT_SETTINGS["llm_provider"] == "nvidia"


async def test_list_models_from_api(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/models"
        return httpx.Response(
            200, json={"data": [{"id": "meta/llama-3.3-70b-instruct"}, {"id": "qwen/qwen2.5-coder-32b-instruct"}]}
        )

    _mock_client(monkeypatch, handler)
    save_settings({"nvidia_api_key": "nvapi-test"})
    models = await NvidiaProvider().list_models()
    assert len(models) == 2
    assert models[0]["id"] == "meta/llama-3.3-70b-instruct"


async def test_list_models_falls_back_to_catalogue_on_error(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text="boom")

    _mock_client(monkeypatch, handler)
    save_settings({"nvidia_api_key": "nvapi-test"})
    models = await NvidiaProvider().list_models()
    assert models == NvidiaProvider.CATALOGUE


async def test_list_models_without_key_returns_catalogue():
    models = await NvidiaProvider().list_models()
    assert models == NvidiaProvider.CATALOGUE


async def test_test_connection_success(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/chat/completions"
        assert request.headers["authorization"] == "Bearer nvapi-test"
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": "ONLINE"}}],
                "model": "meta/llama-3.3-70b-instruct",
                "usage": {"prompt_tokens": 5, "completion_tokens": 1},
            },
        )

    _mock_client(monkeypatch, handler)
    save_settings({"nvidia_api_key": "nvapi-test"})
    result = await NvidiaProvider().test_connection()
    assert result["ok"] is True
    assert result["reply"] == "ONLINE"


async def test_test_connection_without_key():
    result = await NvidiaProvider().test_connection()
    assert result["ok"] is False
    assert "No NVIDIA API key" in result["error"]


async def test_test_connection_reports_http_error(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"detail": "invalid api key"})

    _mock_client(monkeypatch, handler)
    save_settings({"nvidia_api_key": "nvapi-bad"})
    result = await NvidiaProvider().test_connection()
    assert result["ok"] is False
    assert result["error"]


# --------------------------------------------------------------------------- model auto-select


def test_pick_nvidia_model_prefers_general_models():
    from khanai.server import _pick_nvidia_model

    models = [
        {"id": "nvidia/llama-3.1-nemotron-safety-guard-8b-v3", "label": "guard"},
        {"id": "nvidia/llama-3.1-nemotron-70b-instruct", "label": "nemotron"},
        {"id": "meta/llama-3.3-70b-instruct", "label": "llama"},
    ]
    assert _pick_nvidia_model(models) == "nvidia/llama-3.1-nemotron-70b-instruct"


def test_pick_nvidia_model_skips_specialised_models():
    from khanai.server import _pick_nvidia_model

    models = [
        {"id": "nvidia/llama-3.1-nemotron-safety-guard-8b-v3", "label": "guard"},
        {"id": "baai/bge-m3", "label": "embed"},
        {"id": "google/gemma-3-27b-it", "label": "gemma"},
    ]
    assert _pick_nvidia_model(models) == "google/gemma-3-27b-it"


def test_pick_nvidia_model_returns_empty_when_nothing_suitable():
    from khanai.server import _pick_nvidia_model

    models = [{"id": "baai/bge-m3", "label": "embed"}]
    assert _pick_nvidia_model(models) == ""
