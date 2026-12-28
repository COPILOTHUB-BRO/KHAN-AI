from __future__ import annotations

import json

import pytest

from khanai.llm.offline import build_offline_provider


@pytest.mark.asyncio
async def test_offline_provider_plans_system_requests():
    provider = build_offline_provider()
    from khanai.llm import ChatMessage

    response = await provider.complete(
        [
            ChatMessage("system", "You are the PLANNER inside KHAN AI."),
            ChatMessage("user", "check my cpu and ram usage"),
        ]
    )
    payload = json.loads(response.text)
    assert payload["steps"][0]["agent"] == "monitor"
    assert response.provider == "offline-fallback"


@pytest.mark.asyncio
async def test_offline_provider_selects_matching_tool():
    provider = build_offline_provider()
    from khanai.llm import ChatMessage

    response = await provider.complete(
        [
            ChatMessage("system", "You are the SYSTEM MONITOR AGENT."),
            ChatMessage("user", "show cpu and memory stats"),
        ]
    )
    payload = json.loads(response.text)
    assert payload["tool"] == "system_status"


@pytest.mark.asyncio
async def test_offline_provider_summarizes_tool_result():
    provider = build_offline_provider()
    from khanai.llm import ChatMessage

    response = await provider.complete(
        [
            ChatMessage("system", "You are the SYSTEM MONITOR AGENT."),
            ChatMessage("user", "show cpu"),
            ChatMessage("user", 'Tool result:\n{"ok": true, "cpu_percent": 12.5}'),
        ]
    )
    payload = json.loads(response.text)
    assert "final" in payload
    assert "12.5" in payload["final"]


@pytest.mark.asyncio
async def test_complete_falls_back_to_offline_when_no_provider(monkeypatch):
    from khanai.llm import providers
    from khanai.llm.providers import ChatMessage

    monkeypatch.setattr(providers.GeminiProvider, "available", lambda self: False)
    monkeypatch.setattr(providers.OpenAICompatibleProvider, "available", lambda self: False)

    response = await providers.complete([ChatMessage("user", "hello")])
    assert response.provider == "offline-fallback"
