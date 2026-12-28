from __future__ import annotations

import pytest

from khanai.llm import ChatMessage, parse_json
from khanai.llm.providers import GeminiProvider, OllamaProvider, ProviderError, available_providers


def test_parse_json_plain():
    assert parse_json('{"a": 1}') == {"a": 1}


def test_parse_json_code_fence():
    assert parse_json('```json\n{"a": 2}\n```') == {"a": 2}


def test_parse_json_embedded():
    assert parse_json('Sure! {"a": 3} done') == {"a": 3}


def test_parse_json_invalid():
    with pytest.raises(ValueError):
        parse_json("no json here")


def test_provider_listing_shape():
    providers = available_providers()
    ids = {p["id"] for p in providers}
    assert {"gemini", "nvidia", "ollama", "openai", "custom"} <= ids
    assert all("available" in p for p in providers)


def test_provider_without_key_is_unavailable():
    assert GeminiProvider().available() is False


def test_ollama_needs_no_key():
    assert OllamaProvider().available() is True


@pytest.mark.asyncio
async def test_complete_without_any_provider_uses_offline_fallback(monkeypatch):
    """With no provider configured the assistant stays usable via the offline engine."""
    from khanai.llm import providers
    from khanai.llm.providers import ChatMessage

    monkeypatch.setattr(
        providers.GeminiProvider, "available", lambda self: False
    )
    monkeypatch.setattr(
        providers.OpenAICompatibleProvider, "available", lambda self: False
    )
    response = await providers.complete([ChatMessage("user", "hi")])
    assert response.provider == "offline-fallback"
