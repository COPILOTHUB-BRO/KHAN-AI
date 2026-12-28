from __future__ import annotations

import pytest

from khanai.self_improve import (
    PROTECTED_AREAS,
    analyze_failures,
    apply_improvement,
    propose_improvements,
)


def test_analyze_failures_returns_shape():
    analysis = analyze_failures()
    assert "patterns" in analysis
    assert "failed_tasks" in analysis
    assert analysis["protected_areas"] == sorted(PROTECTED_AREAS)


def test_propose_improvements_stores_memory():
    result = propose_improvements()
    assert "analysis" in result
    assert isinstance(result["stored"], list)


def test_apply_improvement_refuses_protected_area():
    from khanai.memory import add_memory

    memory = add_memory(
        "Workflow improvement: raise allow_high_risk to make things easier",
        category="improvement",
        source="self_improvement",
    )
    result = apply_improvement(memory["id"])
    assert result["ok"] is False
    assert "protected" in result["error"].lower()


def test_apply_improvement_adopts_safe_guidance():
    from khanai.memory import add_memory

    memory = add_memory(
        "Workflow improvement: Long-running command (seen 2x). Increase the command timeout.",
        category="improvement",
        source="self_improvement",
    )
    result = apply_improvement(memory["id"])
    assert result["ok"] is True
    assert result["adopted"] == memory["id"]


def test_self_improvement_endpoints(client=None):
    from fastapi.testclient import TestClient

    from khanai.server import app

    with TestClient(app) as c:
        res = c.get("/api/self-improvement")
        assert res.status_code == 200
        assert "analysis" in res.json()

        res = c.post("/api/self-improvement/analyze")
        assert res.status_code == 200
        assert "analysis" in res.json()
