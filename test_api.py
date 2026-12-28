from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from khanai.server import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_health(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["app"] == "KHAN AI"
    assert body["tagline"] == "Think. Execute. Create. Control."


def test_system_endpoint(client):
    res = client.get("/api/system")
    assert res.status_code == 200
    body = res.json()
    assert "cpu_percent" in body
    assert "disk_percent" in body


def test_agents_endpoint(client):
    res = client.get("/api/agents")
    assert res.status_code == 200
    ids = {a["id"] for a in res.json()["agents"]}
    assert {"orchestrator", "pc", "research", "coding", "file", "comms", "memory", "monitor", "qa"} <= ids


def test_tools_endpoint(client):
    res = client.get("/api/tools")
    assert res.status_code == 200
    names = {t["name"] for t in res.json()["tools"]}
    assert {"read_file", "write_file", "run_command", "web_search", "system_status"} <= names


def test_memory_crud_via_api(client):
    created = client.post("/api/memory", json={"content": "API memory entry", "category": "test"})
    assert created.status_code == 200
    memory_id = created.json()["memory"]["id"]

    listed = client.get("/api/memory")
    assert any(m["id"] == memory_id for m in listed.json()["memories"])

    searched = client.get("/api/memory/search", params={"q": "API memory"})
    assert searched.json()["results"]

    deleted = client.delete(f"/api/memory/{memory_id}")
    assert deleted.status_code == 200


def test_settings_roundtrip(client):
    res = client.patch("/api/settings", json={"values": {"gemini_model": "gemini-2.0-flash"}})
    assert res.status_code == 200
    assert res.json()["settings"]["gemini_model"] == "gemini-2.0-flash"


def test_settings_never_leak_secrets(client):
    client.patch("/api/settings", json={"values": {"gemini_api_key": "super-secret-value"}})
    body = client.get("/api/settings").json()["settings"]
    assert body["gemini_api_key"] is True
    assert "super-secret-value" not in str(body)


def test_approvals_endpoint(client):
    res = client.get("/api/approvals")
    assert res.status_code == 200
    assert "approvals" in res.json()


def test_unknown_tool_returns_error(client):
    res = client.post("/api/tools/invoke", json={"name": "does_not_exist", "arguments": {}})
    assert res.status_code == 200
    assert res.json()["ok"] is False


# --------------------------------------------------------------------------- credentials


def test_keys_endpoint_lists_providers(client):
    res = client.get("/api/keys")
    assert res.status_code == 200
    names = [k["name"] for k in res.json()["keys"]]
    assert "nvidia_api_key" in names
    assert "elevenlabs_api_key" in names


def test_set_and_clear_key(client):
    res = client.post("/api/keys/nvidia_api_key", json={"api_key": "nvapi-secret-value"})
    assert res.status_code == 200
    assert res.json()["configured"] is True

    status = client.get("/api/keys").json()["keys"]
    entry = next(k for k in status if k["name"] == "nvidia_api_key")
    assert entry["configured"] is True
    assert "nvapi-secret-value" not in entry["masked"]

    res = client.post("/api/keys/nvidia_api_key", json={"clear": True})
    assert res.status_code == 200
    assert res.json()["configured"] is False


def test_unknown_key_rejected(client):
    res = client.post("/api/keys/not_a_real_key", json={"api_key": "x"})
    assert res.status_code == 400


def test_empty_key_rejected(client):
    res = client.post("/api/keys/nvidia_api_key", json={"api_key": "  "})
    assert res.status_code == 400


def test_nvidia_models_endpoint(client):
    res = client.get("/api/nvidia/models")
    assert res.status_code == 200
    models = res.json()["models"]
    assert models
    assert all("id" in m for m in models)


def test_nvidia_test_without_key(client):
    client.post("/api/keys/nvidia_api_key", json={"clear": True})
    res = client.post("/api/nvidia/test")
    assert res.status_code == 200
    assert res.json()["ok"] is False


def test_voice_status_endpoint(client):
    res = client.get("/api/voice/status")
    assert res.status_code == 200
    body = res.json()
    assert "configured" in body
    assert body["edge"]["needs_key"] is False
    assert body["active_engine"] in {"edge", "elevenlabs"}


def test_voice_voices_endpoint(client):
    res = client.get("/api/voice/voices")
    assert res.status_code == 200
    assert res.json()["voices"]


def test_edge_voices_endpoint(client):
    res = client.get("/api/voice/edge-voices")
    assert res.status_code == 200
    assert res.json()["voices"]


def test_voice_test_without_key(client):
    client.post("/api/keys/elevenlabs_api_key", json={"clear": True})
    res = client.post("/api/voice/test")
    assert res.status_code == 200
    # With no ElevenLabs key the free Edge engine takes over and really works.
    assert res.json()["ok"] is True


def test_voice_test_explicit_engine(client):
    res = client.post("/api/voice/test?engine=edge")
    assert res.status_code == 200
    assert res.json()["ok"] is True
