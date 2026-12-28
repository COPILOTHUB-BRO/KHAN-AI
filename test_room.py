from __future__ import annotations

import asyncio

import pytest

from khanai import room


async def _clean_room() -> None:
    room._presence.clear()


# --------------------------------------------------------------------------- messages


@pytest.mark.asyncio
async def test_room_message_is_stored_and_returned():
    await _clean_room()
    message = room.add_message("lobby", "alice", "namaste")
    assert message["author"] == "alice"
    assert message["role"] == "user"
    listed = room.list_messages("lobby")
    assert listed[-1]["id"] == message["id"]
    assert listed[-1]["content"] == "namaste"


@pytest.mark.asyncio
async def test_room_rejects_empty_messages():
    await _clean_room()
    with pytest.raises(ValueError):
        room.add_message("lobby", "alice", "   ")


@pytest.mark.asyncio
async def test_room_truncates_very_long_messages():
    await _clean_room()
    message = room.add_message("lobby", "alice", "x" * 5000)
    assert len(message["content"]) <= 2000


@pytest.mark.asyncio
async def test_room_messages_are_scoped_to_the_room():
    await _clean_room()
    room.add_message("lobby", "alice", "in the lobby")
    room.add_message("other", "bob", "in the other room")
    lobby = room.list_messages("lobby")
    assert all(m["room_id"] == "lobby" for m in lobby)
    assert all(m["content"] != "in the other room" for m in lobby)


# --------------------------------------------------------------------------- presence


@pytest.mark.asyncio
async def test_presence_counts_distinct_visitors():
    await _clean_room()
    assert room.presence("lobby")["online"] == 0
    room.touch_presence("lobby", "g_1")
    room.touch_presence("lobby", "g_2")
    room.touch_presence("lobby", "g_1")
    assert room.presence("lobby")["online"] == 2


@pytest.mark.asyncio
async def test_presence_expires_stale_visitors():
    await _clean_room()
    room.touch_presence("lobby", "g_old")
    # Pretend the visitor was last seen long ago.
    room._room_state("lobby")["g_old"] = 0.0
    assert room.presence("lobby")["online"] == 0


@pytest.mark.asyncio
async def test_room_list_reports_the_live_count():
    await _clean_room()
    room.touch_presence("lobby", "g_1")
    rooms = room.list_rooms()
    lobby = next(r for r in rooms if r["id"] == "lobby")
    assert lobby["online"] == 1
    assert lobby["title"]
