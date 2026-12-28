"""The KHAN AI live room.

A room is a shared space where every visitor talks to the same agent. The
messages are stored in SQLite (so the room has a real history) and broadcast
over the event bus (so every connected client sees them live).

Presence is derived from the number of clients currently subscribed to the
event feed - it is a real count, never a simulated one.
"""

from __future__ import annotations

import time
from typing import Any

from .db import get_connection
from .events import bus

ROOMS: dict[str, dict[str, Any]] = {
    "lobby": {
        "id": "lobby",
        "title": "Lobby",
        "description": "The main KHAN AI room. Everyone here talks to the same agent.",
    },
}

# Room id -> {session key: last seen timestamp}
_presence: dict[str, dict[str, float]] = {}
PRESENCE_TTL_SECONDS = 90.0

MAX_MESSAGE_LENGTH = 2000


def _room_state(room_id: str) -> dict[str, float]:
    return _presence.setdefault(room_id, {})


def touch_presence(room_id: str, session_key: str) -> int:
    """Record that a client is present in the room and return the count."""
    state = _room_state(room_id)
    now = time.time()
    state[session_key] = now
    prune_presence(room_id)
    return len(state)


def prune_presence(room_id: str) -> None:
    state = _room_state(room_id)
    cutoff = time.time() - PRESENCE_TTL_SECONDS
    for key in [k for k, seen in state.items() if seen < cutoff]:
        state.pop(key, None)


def presence(room_id: str = "lobby") -> dict[str, Any]:
    """Who is in the room right now."""
    prune_presence(room_id)
    state = _room_state(room_id)
    return {
        "room": room_id,
        "online": len(state),
        "event_subscribers": bus.subscriber_count(),
        "members": [
            {"id": key, "last_seen": int(seen)} for key, seen in list(state.items())[:50]
        ],
    }


def list_rooms() -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for room_id, meta in ROOMS.items():
        info = presence(room_id)
        out.append({**meta, "online": info["online"]})
    return out


def add_message(room_id: str, author: str, text: str, role: str = "user") -> dict[str, Any]:
    """Store a room message and broadcast it to everyone in the room."""
    content = (text or "").strip()[:MAX_MESSAGE_LENGTH]
    if not content:
        raise ValueError("Message is empty")

    conn = get_connection()
    cur = conn.execute(
        "INSERT INTO room_messages (room_id, author, role, content) VALUES (?,?,?,?)",
        (room_id, author[:64], role, content),
    )
    conn.commit()
    row = conn.execute(
        "SELECT * FROM room_messages WHERE id = ?", (cur.lastrowid,)
    ).fetchone()
    message = dict(row)

    # Broadcast so every connected client updates immediately.
    bus.publish_nowait("room_message", message)
    return message


def list_messages(room_id: str = "lobby", limit: int = 60) -> list[dict[str, Any]]:
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM room_messages WHERE room_id = ? ORDER BY id DESC LIMIT ?",
        (room_id, max(1, min(limit, 200))),
    ).fetchall()
    return [dict(row) for row in reversed(rows)]
