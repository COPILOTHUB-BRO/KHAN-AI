"""End-to-end pipeline test with a stubbed LLM.

Verifies that a real request goes through: plan -> agent -> tool -> verify -> report,
that the tool is actually executed, and that the result is persisted.
"""

from __future__ import annotations

import json
import os

import pytest

from khanai.db import get_connection
from khanai.events import bus


class FakeResponse:
    def __init__(self, text: str) -> None:
        self.text = text
        self.provider = "fake"
        self.model = "fake-model"
        self.usage = {}


@pytest.mark.asyncio
async def test_full_pipeline_writes_real_file(monkeypatch, tmp_path):
    from khanai import agents as agents_module
    from khanai import orchestrator

    target = tmp_path / "khan_pipeline.txt"
    calls: list[str] = []

    async def fake_complete(messages, **kwargs):
        system = messages[0].content
        body = "\n".join(m.content for m in messages[1:])
        calls.append(body)

        if "PLANNER" in system:
            return FakeResponse(
                json.dumps(
                    {
                        "understanding": "create a proof file",
                        "complexity": "simple",
                        "steps": [
                            {
                                "agent": "file",
                                "instruction": f"write the text 'proof' to {target}",
                                "goal": "the file exists on disk",
                            }
                        ],
                    }
                )
            )

        if "QUALITY ASSURANCE" in system:
            return FakeResponse(
                json.dumps({"final": f"Verified: {target} exists and contains the text."})
            )

        if "FILE MANAGEMENT AGENT" in system:
            return FakeResponse(
                json.dumps(
                    {
                        "thought": "writing the file",
                        "tool": "write_file",
                        "args": {"path": str(target), "content": "proof"},
                    }
                )
            )

        return FakeResponse(json.dumps({"final": "File written."}))

    monkeypatch.setattr(orchestrator, "complete", fake_complete)
    monkeypatch.setattr(agents_module, "complete", fake_complete)

    from khanai.config import get_settings, save_settings

    save_settings({"auto_approve_medium_risk": True})
    get_settings(refresh=True)

    events: list[str] = []
    original_publish = bus.publish

    async def capture(event_type, payload=None):
        events.append(event_type)
        return await original_publish(event_type, payload)

    monkeypatch.setattr(bus, "publish", capture)

    result = await orchestrator.handle_request("create a proof file for me")

    assert result["ok"] is True
    assert target.exists(), "the agent must actually write the file"
    assert target.read_text() == "proof"
    assert "task_started" in events
    assert "task_complete" in events

    conn = get_connection()
    row = conn.execute("SELECT * FROM tasks WHERE id = ?", (result["task_id"],)).fetchone()
    assert row is not None
    assert row["status"] == "completed"
    assert "file" in row["assigned_agent"]

    log_rows = conn.execute(
        "SELECT * FROM activity_log WHERE task_id = ?", (result["task_id"],)
    ).fetchall()
    assert len(log_rows) > 0
