from __future__ import annotations

import json

import pytest

from khanai.agents import (
    _format_payload_answer,
    _infer_tool_from_args,
    _resolve_tool_name,
)
from khanai.llm.providers import parse_json
from khanai.tools.shell import _resolve_cwd


# --------------------------------------------------------------------------- parse_json


def test_parse_json_plain():
    assert parse_json('{"a": 1}') == {"a": 1}


def test_parse_json_fenced():
    assert parse_json('```json\n{"a": 1}\n```') == {"a": 1}


def test_parse_json_with_surrounding_prose():
    text = "Here is the plan you asked for:\n{\"steps\": [1, 2]}\nHope that helps!"
    assert parse_json(text) == {"steps": [1, 2]}


def test_parse_json_handles_braces_inside_strings():
    text = 'Sure thing. {"note": "use {braces} carefully", "n": 2} - done'
    assert parse_json(text) == {"note": "use {braces} carefully", "n": 2}


def test_parse_json_nested_objects():
    text = 'Result: {"a": {"b": {"c": [1, 2]}}, "d": "}"} end'
    assert parse_json(text) == {"a": {"b": {"c": [1, 2]}}, "d": "}"}


def test_parse_json_rejects_garbage():
    with pytest.raises(ValueError):
        parse_json("no json here at all")


def test_parse_json_rejects_empty():
    with pytest.raises(ValueError):
        parse_json("")


# --------------------------------------------------------------------------- tool resolution


def test_resolve_tool_name_from_tool_key():
    assert _resolve_tool_name({"tool": "system_status"}, ["system_status"]) == "system_status"


def test_resolve_tool_name_from_action_key():
    assert _resolve_tool_name({"action": "system_status"}, ["system_status"]) == "system_status"


def test_resolve_tool_name_from_nested_function():
    payload = {"function": {"name": "run_command"}}
    assert _resolve_tool_name(payload, ["run_command"]) == "run_command"


def test_resolve_tool_name_prefers_allowed_tool():
    payload = {"action": "some_other_tool", "tool": "system_status"}
    assert _resolve_tool_name(payload, ["system_status"]) == "system_status"


def test_resolve_tool_name_returns_unknown_when_none_match():
    assert _resolve_tool_name({"tool": "nope"}, ["system_status"]) == "nope"


def test_infer_tool_from_args():
    payload = {"command": "ls -la", "cwd": "/tmp"}
    assert _infer_tool_from_args(payload, ["run_command", "system_status"]) == "run_command"


def test_infer_tool_from_args_picks_best_match():
    payload = {"path": "/tmp/x", "content": "hello"}
    tools = ["run_command", "write_file"]
    assert _infer_tool_from_args(payload, tools) == "write_file"


def test_infer_tool_from_args_ignores_meta_keys():
    payload = {"thought": "hmm", "command": "ls"}
    assert _infer_tool_from_args(payload, ["run_command"]) == "run_command"


def test_infer_tool_from_args_returns_empty_without_match():
    assert _infer_tool_from_args({"random": 1}, ["run_command"]) == ""


# --------------------------------------------------------------------------- payload answers


def test_format_payload_answer():
    out = _format_payload_answer({"cpu_percent": 12.5, "thought": "ignored"})
    assert "cpu_percent: 12.5" in out
    assert "ignored" not in out


def test_format_payload_answer_with_nested_value():
    out = _format_payload_answer({"data": {"x": 1}})
    assert '"x": 1' in out


# --------------------------------------------------------------------------- cwd handling


def test_resolve_cwd_none():
    assert _resolve_cwd(None) == (None, None)


def test_resolve_cwd_empty_string():
    assert _resolve_cwd("") == (None, None)
    assert _resolve_cwd("   ") == (None, None)


def test_resolve_cwd_missing_directory():
    directory, error = _resolve_cwd("/definitely/not/here")
    assert directory is None
    assert "does not exist" in error


def test_resolve_cwd_existing_directory(tmp_path):
    directory, error = _resolve_cwd(str(tmp_path))
    assert error is None
    assert directory == str(tmp_path)


# --------------------------------------------------------------------------- shell tool


async def test_run_command_with_empty_cwd_runs():
    from khanai.tools.shell import run_command

    result = await run_command("echo hello-khan")
    assert result["ok"] is True
    assert "hello-khan" in result["stdout"]


async def test_run_command_with_missing_cwd_reports_clearly():
    from khanai.tools.shell import run_command

    result = await run_command("echo hi", cwd="/definitely/not/here")
    assert result["ok"] is False
    assert "does not exist" in result["error"]


async def test_run_command_captures_stderr():
    from khanai.tools.shell import run_command

    result = await run_command("echo boom 1>&2")
    assert "boom" in result["stderr"]


# --------------------------------------------------------------------------- system snapshot


def test_system_snapshot_exposes_readable_memory_sizes():
    from khanai.tools.system import system_snapshot

    snapshot = system_snapshot()
    assert "ram_total_mb" in snapshot
    assert "ram_used_mb" in snapshot
    assert "ram_total_gb" in snapshot
    if snapshot.get("ram_total_bytes"):
        assert snapshot["ram_total_mb"] == pytest.approx(
            snapshot["ram_total_bytes"] / (1024 * 1024), rel=0.01
        )
        assert snapshot["ram_total_gb"] == pytest.approx(
            snapshot["ram_total_bytes"] / (1024**3), rel=0.01
        )


def test_system_snapshot_bytes_are_labelled():
    from khanai.tools.system import system_snapshot

    snapshot = system_snapshot()
    assert "ram_total_bytes" in snapshot
    assert "ram_total" not in snapshot
