from __future__ import annotations

import asyncio
import json

import pytest

from khanai import tasks
from khanai.privacy import scrub, scrub_messages
from khanai.timers import add_timer, cancel_timer, fire_due_timers, list_timers


class FakeResponse:
    def __init__(self, text: str) -> None:
        self.text = text
        self.provider = "fake"
        self.model = "fake-model"
        self.usage = {}


async def _clean_registry() -> None:
    """Reset the shared task registry so cases stay independent."""
    await tasks.reset()


# --------------------------------------------------------------------------- cancellation


@pytest.mark.asyncio
async def test_cancel_marks_task_and_reports_running():
    await _clean_registry()
    await tasks.register_task("t1")
    assert tasks.is_cancelled("t1") is False
    was_running = await tasks.cancel_task("t1")
    assert was_running is True
    assert tasks.is_cancelled("t1") is True
    await tasks.finish_task("t1")


@pytest.mark.asyncio
async def test_emergency_stop_cancels_everything():
    await _clean_registry()
    await tasks.register_task("a")
    await tasks.register_task("b")
    stopped = await tasks.cancel_all()
    assert set(stopped) == {"a", "b"}
    assert tasks.is_cancelled("a") is True
    assert tasks.is_cancelled("b") is True
    await tasks.resume_all()
    assert tasks.is_cancelled("a") is False


@pytest.mark.asyncio
async def test_emergency_stop_does_not_disable_new_tasks():
    """After an E-Stop a brand new task must still be able to run."""
    await _clean_registry()
    await tasks.register_task("old")
    await tasks.cancel_all()
    await tasks.resume_all()

    await tasks.register_task("new")
    assert tasks.is_cancelled("new") is False
    assert "new" in tasks.running_tasks()
    await tasks.finish_task("new")


@pytest.mark.asyncio
async def test_cancel_all_only_returns_active_tasks():
    await _clean_registry()
    await tasks.register_task("live")
    stopped = await tasks.cancel_all()
    assert stopped == ["live"]
    # The task stays registered until it actually unwinds - cancellation is
    # cooperative, so the flag is what stops it, not the registry entry.
    assert tasks.running_tasks() == ["live"]
    assert tasks.is_cancelled("live") is True
    await tasks.finish_task("live")
    await tasks.resume_all()


@pytest.mark.asyncio
async def test_stop_during_planning_is_honoured():
    """A Stop pressed while the planner is still thinking must not be lost."""
    await _clean_registry()
    await tasks.start_task("planning")
    assert tasks.is_cancelled("planning") is False
    await tasks.cancel_task("planning")
    assert tasks.is_cancelled("planning") is True
    assert "planning" in tasks.active_tasks()
    await tasks.finish_task("planning")
    assert tasks.is_cancelled("planning") is False


@pytest.mark.asyncio
async def test_finished_task_clears_its_stop_flag():
    await _clean_registry()
    await tasks.register_task("done")
    await tasks.cancel_task("done")
    await tasks.finish_task("done")
    assert tasks.is_cancelled("done") is False
    assert "done" not in tasks.active_tasks()


@pytest.mark.asyncio
async def test_execute_plan_stops_when_cancelled(monkeypatch):
    from khanai import agents as agents_module
    from khanai import orchestrator

    await _clean_registry()

    async def fake_complete(messages, **kwargs):
        return FakeResponse(json.dumps({"final": "done"}))

    monkeypatch.setattr(agents_module, "complete", fake_complete)

    plan_data = {
        "understanding": "two steps",
        "steps": [
            {"agent": "monitor", "instruction": "one", "goal": "g"},
            {"agent": "monitor", "instruction": "two", "goal": "g"},
        ],
    }

    # Cancel before the first step runs.
    await tasks.cancel_task("stopme")
    outcome = await orchestrator.execute_plan(plan_data, "req", task_id="stopme", verify=False)
    assert outcome["cancelled"] is True
    assert outcome["ok"] is False


@pytest.mark.asyncio
async def test_cancelled_task_is_persisted(monkeypatch):
    """A stopped task must be recorded as cancelled in the task table."""
    from khanai import agents as agents_module
    from khanai import orchestrator
    from khanai.db import get_connection

    await _clean_registry()

    async def fake_complete(messages, **kwargs):
        return FakeResponse(json.dumps({"final": "done"}))

    monkeypatch.setattr(agents_module, "complete", fake_complete)

    plan_data = {
        "understanding": "one step",
        "steps": [{"agent": "monitor", "instruction": "one", "goal": "g"}],
    }
    await tasks.cancel_task("persisted")
    outcome = await orchestrator.execute_plan(plan_data, "req", task_id="persisted", verify=False)
    assert outcome["cancelled"] is True

    conn = get_connection()
    row = conn.execute("SELECT status FROM tasks WHERE id = ?", ("persisted",)).fetchone()
    assert row is not None
    assert row["status"] == "cancelled"


@pytest.mark.asyncio
async def test_agent_run_reports_cancelled(monkeypatch):
    from khanai import agents as agents_module

    await _clean_registry()

    async def fake_complete(messages, **kwargs):  # pragma: no cover - never reached
        raise AssertionError("the agent should not call the model once cancelled")

    monkeypatch.setattr(agents_module, "complete", fake_complete)
    await tasks.cancel_task("agentstop")
    result = await agents_module.run_agent("monitor", "check", task_id="agentstop")
    assert result["cancelled"] is True
    assert result["ok"] is False


# --------------------------------------------------------------------------- privacy


def test_scrub_removes_api_keys():
    text = "my key is sk-abcdefghijklmnopqrstuvwxyz012345"
    cleaned = scrub(text)
    assert "sk-abcdefghijklmnopqrstuvwxyz012345" not in cleaned
    assert "REDACTED" in cleaned


def test_scrub_removes_card_numbers_and_otp():
    cleaned = scrub("card 4111 1111 1111 1111 and otp=123456")
    assert "4111 1111 1111 1111" not in cleaned
    assert "123456" not in cleaned


def test_scrub_keeps_ordinary_text():
    text = "Please check my CPU usage and write the report to notes.md"
    assert scrub(text) == text


def test_scrub_messages_leaves_system_prompt_alone():
    from khanai.llm.providers import ChatMessage

    messages = [
        ChatMessage("system", "you are KHAN AI"),
        ChatMessage("user", "key sk-abcdefghijklmnopqrstuvwxyz012345"),
    ]
    cleaned = scrub_messages(messages)
    assert cleaned[0].content == "you are KHAN AI"
    assert "sk-abcdefghijklmnopqrstuvwxyz012345" not in cleaned[1].content
    # The original list is not mutated.
    assert messages[1].content.startswith("key sk-")


def test_scrub_messages_also_cleans_tool_output():
    from khanai.llm.providers import ChatMessage

    messages = [
        ChatMessage("system", "you are KHAN AI"),
        ChatMessage("tool", "config contains sk-abcdefghijklmnopqrstuvwxyz012345"),
    ]
    cleaned = scrub_messages(messages)
    assert "sk-abcdefghijklmnopqrstuvwxyz012345" not in cleaned[1].content
    assert messages[1].content.startswith("config contains sk-")


def test_scrub_removes_bearer_tokens_and_aws_keys():
    cleaned = scrub("Authorization: Bearer abcdefghijklmnopqrstuvwx and AKIA1234567890ABCDEF")
    assert "abcdefghijklmnopqrstuvwx" not in cleaned
    assert "AKIA1234567890ABCDEF" not in cleaned


def test_scrub_removes_passwords():
    cleaned = scrub("password: hunter2secret")
    assert "hunter2secret" not in cleaned
    assert "REDACTED" in cleaned


# --------------------------------------------------------------------------- clipboard


@pytest.mark.asyncio
async def test_clipboard_write_then_read_round_trip():
    from khanai.tools.registry import invoke

    marker = f"khan-clip-{int(__import__('time').time() * 1000)}"
    wrote = await invoke("clipboard_write", {"text": marker})
    if not wrote.get("ok"):
        # No clipboard mechanism is available on this machine - the tool must
        # report that honestly instead of pretending it worked.
        assert "error" in wrote
        return
    read = await invoke("clipboard_read", {})
    assert read.get("ok") is True
    assert marker in str(read.get("text", ""))


# --------------------------------------------------------------------------- timers


def test_timer_is_created_and_listed():
    timer = add_timer("stretch", 120)
    assert timer["ok"] is True
    assert timer["status"] == "pending"
    listed = list_timers()
    assert any(t["id"] == timer["id"] for t in listed)


def test_timer_can_be_cancelled():
    timer = add_timer("standup", 60)
    result = cancel_timer(timer["id"])
    assert result["ok"] is True
    assert cancel_timer("does-not-exist")["ok"] is False


@pytest.mark.asyncio
async def test_due_timer_fires():
    timer = add_timer("now", 1)
    await asyncio.sleep(1.05)
    await fire_due_timers()
    stored = next(t for t in list_timers() if t["id"] == timer["id"])
    assert stored["status"] == "fired"


@pytest.mark.asyncio
async def test_timer_fires_over_the_event_bus():
    from khanai.events import bus

    seen: list[dict] = []

    async def listener():
        async for event in bus.subscribe():
            if event["type"] == "timer_fired":
                seen.append(event["payload"])
                return

    task = asyncio.create_task(listener())
    await asyncio.sleep(0.05)  # let the listener subscribe before publishing
    add_timer("ping", 1)
    await asyncio.sleep(1.05)
    await fire_due_timers()
    for _ in range(20):
        if seen:
            break
        await asyncio.sleep(0.05)
    task.cancel()
    try:
        await task
    except (asyncio.CancelledError, Exception):
        pass
    assert seen and seen[0]["label"] == "ping"


# --------------------------------------------------------------------------- tools


@pytest.mark.asyncio
async def test_set_timer_tool_validates_input():
    from khanai.tools.registry import invoke

    bad = await invoke("set_timer", {"label": "x", "seconds": 0})
    assert bad["ok"] is False

    good = await invoke("set_timer", {"label": "water the plants", "seconds": 120})
    assert good["ok"] is True
    assert good["label"] == "water the plants"


@pytest.mark.asyncio
async def test_list_and_cancel_timer_tools():
    from khanai.tools.registry import invoke

    created = await invoke("set_timer", {"label": "call mom", "seconds": 60})
    listed = await invoke("list_timers", {})
    assert listed["ok"] is True
    assert any(t["id"] == created["id"] for t in listed["timers"])

    cancelled = await invoke("cancel_timer", {"timer_id": created["id"]})
    assert cancelled["ok"] is True


def test_utility_agent_knows_the_new_tools():
    from khanai.agents import AGENTS

    assert "utility" in AGENTS
    allowed = AGENTS["utility"].allowed_tools
    assert {"set_timer", "list_timers", "cancel_timer", "clipboard_read", "clipboard_write"} <= set(
        allowed
    )
