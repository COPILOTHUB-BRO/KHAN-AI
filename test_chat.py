from __future__ import annotations

import asyncio

import pytest

from khanai.llm.offline import build_offline_provider
from khanai.llm.providers import ChatMessage
from khanai.persona import (
    CAPABILITY_BLOCK_END,
    CAPABILITY_BLOCK_START,
    PERSONA,
)


def _persona_with_capabilities() -> str:
    block = (
        f"{CAPABILITY_BLOCK_START}\n"
        "- Files & Documents: read and write files on this machine "
        "(read_file, write_file, list_directory)\n"
        "- Utility: timers, reminders and the clipboard (set_timer, clipboard_write)\n"
        f"{CAPABILITY_BLOCK_END}"
    )
    return f"{PERSONA}\n{block}"


async def _chat(system: str, message: str) -> str:
    provider = build_offline_provider()
    response = await provider.complete(
        [ChatMessage("system", system), ChatMessage("user", message)]
    )
    return response.text


# --------------------------------------------------------------------------- chat


@pytest.mark.asyncio
async def test_chat_never_returns_agent_protocol_json():
    """The conversational endpoint must return prose, never the agent JSON."""
    reply = await _chat(PERSONA, "hello there")
    assert not reply.strip().startswith("{")
    assert reply.strip()


@pytest.mark.asyncio
async def test_chat_answers_a_greeting_in_the_users_language():
    hindi = await _chat(PERSONA, "namaste")
    english = await _chat(PERSONA, "hello there")
    assert "Namaste" in hindi
    assert "Namaste" not in english


@pytest.mark.asyncio
async def test_chat_lists_the_live_capabilities():
    reply = await _chat(_persona_with_capabilities(), "kya kar sakte ho?")
    assert "Files & Documents" in reply
    assert "read_file" in reply
    assert "5 tools" in reply  # 3 files + 2 utility tools


@pytest.mark.asyncio
async def test_chat_who_are_you_is_not_a_capability_dump():
    reply = await _chat(PERSONA, "who are you")
    assert "KHAN AI" in reply
    assert "Total" not in reply


@pytest.mark.asyncio
async def test_chat_is_honest_about_the_missing_provider():
    reply = await _chat(PERSONA, "system status check karo")
    assert "provider" in reply.lower()
    assert "Uplink" in reply


@pytest.mark.asyncio
async def test_planner_prompt_still_returns_the_plan_protocol():
    """The planner path must not be affected by the conversational branch."""
    provider = build_offline_provider()
    response = await provider.complete(
        [
            ChatMessage("system", "You are the PLANNER inside KHAN AI."),
            ChatMessage("user", "check my cpu usage"),
        ]
    )
    payload = __import__("json").loads(response.text)
    assert "steps" in payload
    assert payload["steps"]
