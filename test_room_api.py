"""End-to-end tests for the chat endpoint and the live room API."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from khanai.server import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


# --------------------------------------------------------------------------- chat


def test_chat_returns_prose_not_agent_json(client):
    res = client.post("/api/chat", json={"message": "namaste", "session_id": "test-chat"})
    assert res.status_code == 200
    reply = res.json()["reply"].strip()
    assert reply
    assert not reply.startswith("{")
    assert '"final"' not in reply


def test_chat_capability_question_lists_agents(client):
    res = client.post(
        "/api/chat", json={"message": "what can you do", "session_id": "test-caps"}
    )
    assert res.status_code == 200
    reply = res.json()["reply"]
    assert "KHAN AI" in reply
    # The live capability list must be injected, not a placeholder.
    assert "tools live hain" in reply or "tools live" in reply


def test_chat_stores_the_conversation(client):
    client.post("/api/chat", json={"message": "memory probe", "session_id": "test-store"})
    res = client.get("/api/sessions/test-store")
    assert res.status_code == 200
    messages = res.json().get("messages", [])
    assert any(m["role"] == "assistant" for m in messages)


def test_chat_empty_message_is_accepted_and_answered(client):
    res = client.post("/api/chat", json={"message": "   ", "session_id": "test-empty"})
    assert res.status_code == 200
    assert res.json()["reply"].strip()


# --------------------------------------------------------------------------- room


def test_room_list_endpoint(client):
    res = client.get("/api/rooms")
    assert res.status_code == 200
    rooms = res.json()["rooms"]
    lobby = next(r for r in rooms if r["id"] == "lobby")
    assert lobby["title"]
    assert "online" in lobby


def test_room_presence_is_a_real_count(client):
    res = client.get("/api/rooms/lobby/presence")
    assert res.status_code == 200
    body = res.json()
    assert body["room"] == "lobby"
    assert isinstance(body["online"], int)
    assert body["online"] >= 0


def test_room_post_stores_message_and_gets_a_reply(client):
    res = client.post(
        "/api/rooms/lobby/messages",
        json={
            "room_id": "lobby",
            "author": "tester",
            "text": "hello KHAN AI",
            "session_key": "test-session",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["message"]["author"] == "tester"
    assert body["message"]["role"] == "user"
    assert body["reply"]["role"] == "assistant"
    assert body["reply"]["content"].strip()
    assert not body["reply"]["content"].strip().startswith("{")


def test_room_messages_are_listed_back(client):
    client.post(
        "/api/rooms/lobby/messages",
        json={"room_id": "lobby", "author": "tester2", "text": "second message"},
    )
    res = client.get("/api/rooms/lobby/messages")
    assert res.status_code == 200
    messages = res.json()["messages"]
    assert any(m["content"] == "second message" for m in messages)


def test_room_presence_counts_the_poster(client):
    client.post(
        "/api/rooms/lobby/messages",
        json={
            "room_id": "lobby",
            "author": "presence-tester",
            "text": "here",
            "session_key": "presence-key-1",
        },
    )
    res = client.get("/api/rooms/lobby/presence")
    assert res.json()["online"] >= 1


def test_room_rejects_an_empty_message(client):
    res = client.post(
        "/api/rooms/lobby/messages",
        json={"room_id": "lobby", "author": "tester", "text": "   "},
    )
    assert res.status_code == 400


def test_room_join_registers_presence(client):
    res = client.post(
        "/api/rooms/lobby/presence",
        json={"session_key": "join-key-1", "name": "joiner"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["room"] == "lobby"
    assert body["online"] >= 1
    assert any(m["id"] == "join-key-1" for m in body["members"])


def test_room_join_without_a_key_is_a_noop(client):
    res = client.post("/api/rooms/lobby/presence", json={"session_key": ""})
    assert res.status_code == 200
    assert "members" in res.json()
