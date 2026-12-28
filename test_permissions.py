from __future__ import annotations

import json

import pytest

from khanai.permissions import (
    classify,
    list_approvals,
    request_approval,
    requires_approval,
    resolve_approval,
)
from khanai.config import get_settings, save_settings


def test_risk_classification():
    assert classify("read_file").risk == "low"
    assert classify("write_file").risk == "medium"
    assert classify("delete_path").risk == "high"


def test_high_risk_requires_approval():
    settings = get_settings()
    original = settings.get("allow_high_risk")
    save_settings({"allow_high_risk": False})
    assert requires_approval("delete_path") is True
    save_settings({"allow_high_risk": True})
    assert requires_approval("delete_path") is False
    save_settings({"allow_high_risk": original})


def test_approval_flow():
    approval = request_approval(None, "delete_path", {"path": "/tmp/x"}, "high")
    pending = list_approvals("pending")
    assert any(a["id"] == approval["id"] for a in pending)
    resolved = resolve_approval(approval["id"], True)
    assert resolved["status"] == "approved"
    assert not any(a["id"] == approval["id"] for a in list_approvals("pending"))


@pytest.mark.asyncio
async def test_tool_invocation_is_blocked_without_approval():
    from khanai.tools.registry import invoke

    save_settings({"allow_high_risk": False})
    result = await invoke("delete_path", {"path": "/tmp/definitely-missing-khan"})
    assert result["ok"] is False
    assert result["needs_approval"] is True


@pytest.mark.asyncio
async def test_low_risk_tool_runs():
    from khanai.tools.registry import invoke

    result = await invoke("list_directory", {"path": "."})
    assert result["ok"] is True
    assert "entries" in result


@pytest.mark.asyncio
async def test_write_tool_runs_under_medium_risk():
    from khanai.tools.registry import invoke

    save_settings({"auto_approve_medium_risk": True})
    result = await invoke("write_file", {"path": "/tmp/khanai-test-file.txt", "content": "ok"})
    assert result["ok"] is True
    assert json.dumps(result)
