from __future__ import annotations

import json

import pytest

from khanai.orchestrator import _compose_final, handle_request, plan


class FakeResponse:
    def __init__(self, text: str) -> None:
        self.text = text
        self.provider = "fake"
        self.model = "fake-model"
        self.usage = {}


@pytest.mark.asyncio
async def test_plan_parses_steps(monkeypatch):
    payload = {
        "understanding": "write a note",
        "complexity": "simple",
        "steps": [{"agent": "file", "instruction": "write note", "goal": "file exists"}],
    }
    from khanai import orchestrator

    async def fake_complete(messages, **kwargs):
        return FakeResponse(json.dumps(payload))

    monkeypatch.setattr(orchestrator, "complete", fake_complete)
    result = await plan("write a note")
    assert result["steps"][0]["agent"] == "file"
    assert result["understanding"] == "write a note"


@pytest.mark.asyncio
async def test_handle_request_executes_plan(monkeypatch):
    from khanai import orchestrator

    async def fake_complete(messages, **kwargs):
        system = messages[0].content
        if "PLANNER" in system:
            return FakeResponse(
                json.dumps(
                    {
                        "understanding": "check status",
                        "complexity": "simple",
                        "steps": [
                            {
                                "agent": "monitor",
                                "instruction": "report system status",
                                "goal": "values returned",
                            }
                        ],
                    }
                )
            )
        if "QUALITY ASSURANCE" in system:
            return FakeResponse(json.dumps({"final": "Verified: system status returned."}))
        return FakeResponse(json.dumps({"final": "System status collected."}))

    monkeypatch.setattr(orchestrator, "complete", fake_complete)

    from khanai import agents as agents_module

    monkeypatch.setattr(agents_module, "complete", fake_complete)

    result = await handle_request("check my system status")
    assert result["ok"] is True
    assert result["results"][0]["agent"] == "monitor"
    assert "check my system status" in result["final"]


def test_compose_final_marks_failures():
    results = [
        {"index": 1, "agent": "file", "instruction": "do x", "ok": True, "output": "done"},
        {"index": 2, "agent": "pc", "instruction": "do y", "ok": False, "output": "boom"},
    ]
    text = _compose_final("req", results, {"performed": False})
    assert "did not complete successfully" in text
    assert "boom" in text
