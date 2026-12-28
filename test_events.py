from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from khanai.server import app


@pytest.mark.asyncio
async def test_event_bus_publishes_to_subscribers():
    from khanai.events import bus

    received: list[dict] = []

    async def listen():
        async for event in bus.subscribe():
            received.append(event)
            break

    task = __import__("asyncio").create_task(listen())
    await __import__("asyncio").sleep(0.05)
    await bus.publish("test_event", {"hello": "world"})
    await __import__("asyncio").wait_for(task, timeout=2)

    assert received
    assert received[0]["type"] == "test_event"
    assert received[0]["payload"] == {"hello": "world"}
    assert "timestamp" in received[0]


def test_sse_endpoint_opens_stream():
    with TestClient(app) as client:
        with client.stream("GET", "/api/events") as response:
            assert response.status_code == 200
            assert response.headers["content-type"].startswith("text/event-stream")
            for chunk in response.iter_text():
                if chunk.strip():
                    assert chunk.startswith(":") or chunk.startswith("data:")
                    break
