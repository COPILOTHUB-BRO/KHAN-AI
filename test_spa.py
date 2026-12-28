"""Tests for the SPA fallback of the mounted static frontend."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient

from khanai.server import SPAStaticFiles


def _client(tmp_path):
    (tmp_path / "index.html").write_text("<html><body>KHAN AI</body></html>")
    assets = tmp_path / "_expo"
    assets.mkdir()
    (assets / "app.js").write_text("console.log('app')")

    app = FastAPI()
    app.mount("/app", SPAStaticFiles(directory=str(tmp_path), html=True), name="frontend")
    return TestClient(app)


def test_spa_route_falls_back_to_index(tmp_path):
    client = _client(tmp_path)
    res = client.get("/app/room")
    assert res.status_code == 200
    assert "KHAN AI" in res.text


def test_spa_root_serves_index(tmp_path):
    client = _client(tmp_path)
    res = client.get("/app/")
    assert res.status_code == 200
    assert "KHAN AI" in res.text


def test_real_assets_are_still_served(tmp_path):
    client = _client(tmp_path)
    res = client.get("/app/_expo/app.js")
    assert res.status_code == 200
    assert "console.log" in res.text
