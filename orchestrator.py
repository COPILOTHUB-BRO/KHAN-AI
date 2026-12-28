"""Orchestrator: plan -> delegate -> verify -> deliver."""

from __future__ import annotations

import json
import uuid
from typing import Any

from .agents import AGENTS, run_agent
from .db import get_connection
from .events import bus
from .llm import ChatMessage, complete, parse_json
from .memory import add_memory, remember_conversation, search_memories
from .permissions import classify
from .tasks import (
    TaskCancelled,
    finish_task,
    is_cancelled,
    register_task,
    start_task,
)

PLANNER_PROMPT = """You are the PLANNER inside KHAN AI.
Break the user's request into the smallest practical ordered steps.

Respond with a single JSON object:
{
  "understanding": "<one sentence restating the real goal>",
  "complexity": "simple|medium|complex",
  "steps": [
    {"agent": "pc|research|coding|file|comms|memory|monitor|utility|qa",
     "instruction": "<what this agent must do>",
     "goal": "<how to verify it succeeded>"}
  ]
}

Choose the agent that best fits each step. Use 1 step for simple requests and
never exceed 8 steps. Verification steps must be concrete and checkable."""


def _new_task_id() -> str:
    return uuid.uuid4().hex[:12]


def _log(task_id: str | None, message: str, level: str = "info", detail: Any = None) -> None:
    conn = get_connection()
    conn.execute(
        "INSERT INTO activity_log (task_id, level, message, detail) VALUES (?,?,?,?)",
        (task_id, level, message, json.dumps(detail, default=str) if detail is not None else None),
    )
    conn.commit()
    bus.publish_nowait("activity", {"task_id": task_id, "level": level, "message": message, "detail": detail})


async def plan(request: str, memory_context: str = "") -> dict[str, Any]:
    messages = [ChatMessage("system", PLANNER_PROMPT)]
    if memory_context:
        messages.append(ChatMessage("system", f"Known user context:\n{memory_context}"))
    messages.append(ChatMessage("user", request))
    response = await complete(messages)
    try:
        payload = parse_json(response.text)
    except ValueError as exc:
        raise ValueError(f"Planner returned invalid JSON: {exc}") from exc
    if not isinstance(payload, dict) or "steps" not in payload:
        raise ValueError("Planner output did not contain steps")
    payload.setdefault("understanding", request)
    payload.setdefault("complexity", "simple")
    payload["provider"] = response.provider
    payload["model"] = response.model
    return payload


async def execute_plan(
    plan_data: dict[str, Any],
    request: str,
    task_id: str | None = None,
    verify: bool = True,
) -> dict[str, Any]:
    task_id = task_id or _new_task_id()
    steps = plan_data.get("steps", [])
    results: list[dict[str, Any]] = []
    _log(task_id, f"Plan created with {len(steps)} step(s)", "info", plan_data.get("understanding"))

    await register_task(task_id)
    try:
        return await _run_steps(plan_data, request, task_id, steps, results, verify)
    except TaskCancelled:
        final_text = _compose_final(request, results, {"performed": False})
        conn = get_connection()
        conn.execute(
            "INSERT INTO tasks (id, user_request, plan_json, status, risk_level, assigned_agent, "
            "result_json, error, completed_at) VALUES (?,?,?,?,?,?,?,?,datetime('now')) "
            "ON CONFLICT(id) DO UPDATE SET status='cancelled', "
            "plan_json=excluded.plan_json, assigned_agent=excluded.assigned_agent, "
            "result_json=excluded.result_json, error=excluded.error, "
            "completed_at=datetime('now')",
            (
                task_id,
                request,
                json.dumps(plan_data, default=str),
                "cancelled",
                classify("run_command").risk,
                ",".join(sorted({r["agent"] for r in results})),
                json.dumps({"results": results, "verification": {"performed": False}}, default=str),
                "Stopped by the operator",
            ),
        )
        conn.commit()
        _log(task_id, "Task stopped by the operator", "warn")
        await bus.publish("task_cancelled", {"task_id": task_id, "summary": final_text})
        return {
            "task_id": task_id,
            "ok": False,
            "cancelled": True,
            "plan": plan_data,
            "results": results,
            "verification": {"performed": False},
            "final": final_text,
        }
    finally:
        await finish_task(task_id)


async def _run_steps(
    plan_data: dict[str, Any],
    request: str,
    task_id: str,
    steps: list[dict[str, Any]],
    results: list[dict[str, Any]],
    verify: bool,
) -> dict[str, Any]:
    for index, step in enumerate(steps, start=1):
        if is_cancelled(task_id):
            raise TaskCancelled(f"Task {task_id} was stopped by the operator.")
        agent_id = str(step.get("agent") or "orchestrator")
        instruction = str(step.get("instruction") or "").strip()
        goal = str(step.get("goal") or "").strip()
        if agent_id not in AGENTS:
            agent_id = "orchestrator"
        await bus.publish(
            "task_step",
            {
                "task_id": task_id,
                "index": index,
                "total": len(steps),
                "agent": agent_id,
                "instruction": instruction,
                "goal": goal,
                "status": "running",
            },
        )
        outcome = await run_agent(
            agent_id,
            instruction + (f"\nVerification goal: {goal}" if goal else ""),
            task_id=task_id,
        )
        if outcome.get("cancelled"):
            raise TaskCancelled(f"Task {task_id} was stopped by the operator.")
        results.append(
            {
                "index": index,
                "agent": agent_id,
                "instruction": instruction,
                "ok": outcome.get("ok", False),
                "output": outcome.get("final") or outcome.get("error"),
                "transcript": outcome.get("transcript", []),
            }
        )
        await bus.publish(
            "task_step",
            {
                "task_id": task_id,
                "index": index,
                "total": len(steps),
                "agent": agent_id,
                "instruction": instruction,
                "status": "success" if outcome.get("ok") else "failed",
                "output": outcome.get("final") or outcome.get("error"),
            },
        )
        if not outcome.get("ok"):
            _log(task_id, f"Step {index} failed in {agent_id}: {outcome.get('error')}", "error")

    verification: dict[str, Any] = {"performed": False}
    if verify and steps and not is_cancelled(task_id):
        summary = "\n".join(
            f"Step {r['index']} ({r['agent']}): {'OK' if r['ok'] else 'FAILED'} -> {r['output']}"
            for r in results
        )
        verification = await run_agent(
            "qa",
            "Verify whether the following executed work actually satisfies the original "
            f"request.\n\nOriginal request: {request}\n\nExecution log:\n{summary}\n\n"
            "Check the claimed results where possible with read_file / run_command. "
            "Reply with a final JSON step object whose 'final' states clearly whether "
            "the task is complete, what is verified, and what is still missing.",
            task_id=task_id,
        )
        if verification.get("cancelled"):
            raise TaskCancelled(f"Task {task_id} was stopped by the operator.")

    final_text = _compose_final(request, results, verification)
    conn = get_connection()
    conn.execute(
        "INSERT INTO tasks (id, user_request, plan_json, status, risk_level, assigned_agent, result_json, completed_at) "
        "VALUES (?,?,?,?,?,?,?,datetime('now')) "
        "ON CONFLICT(id) DO UPDATE SET status=excluded.status, "
        "plan_json=excluded.plan_json, assigned_agent=excluded.assigned_agent, "
        "result_json=excluded.result_json, completed_at=excluded.completed_at",
        (
            task_id,
            request,
            json.dumps(plan_data, default=str),
            "completed" if all(r["ok"] for r in results) else "partial",
            classify("run_command").risk,
            ",".join(sorted({r["agent"] for r in results})),
            json.dumps({"results": results, "verification": verification}, default=str),
        ),
    )
    conn.commit()
    _log(task_id, "Task finished", "success", final_text[:400])
    await bus.publish("task_complete", {"task_id": task_id, "summary": final_text})

    return {
        "task_id": task_id,
        "ok": all(r["ok"] for r in results),
        "plan": plan_data,
        "results": results,
        "verification": verification,
        "final": final_text,
    }


def _compose_final(
    request: str, results: list[dict[str, Any]], verification: dict[str, Any]
) -> str:
    lines = [f"Task: {request}", ""]
    for r in results:
        status = "completed" if r["ok"] else "failed"
        lines.append(f"{r['index']}. [{r['agent']}] {status} — {r['instruction']}")
        if r["output"]:
            lines.append(f"   {str(r['output'])[:600]}")
    if verification.get("performed") is not False and verification.get("final"):
        lines.append("")
        lines.append("Verification:")
        lines.append(str(verification["final"])[:1200])
    failed = [r for r in results if not r["ok"]]
    if failed:
        lines.append("")
        lines.append(f"Note: {len(failed)} step(s) did not complete successfully.")
    return "\n".join(lines)


async def handle_request(
    request: str,
    session_id: str = "default",
    task_id: str | None = None,
    verify: bool = True,
) -> dict[str, Any]:
    """Full pipeline for a natural-language request."""
    task_id = task_id or _new_task_id()
    remember_conversation(session_id, "user", request)
    await bus.publish("task_started", {"task_id": task_id, "request": request})
    # Register before planning so a Stop pressed while the planner is still
    # thinking is honoured instead of being lost.
    await start_task(task_id)

    conn = get_connection()
    conn.execute(
        "INSERT INTO tasks (id, user_request, plan_json, status, risk_level, created_at) "
        "VALUES (?,?,'[]','running',?,datetime('now')) "
        "ON CONFLICT(id) DO UPDATE SET status='running', user_request=excluded.user_request",
        (task_id, request, classify("run_command").risk),
    )
    conn.commit()

    memories = search_memories(request, limit=5)
    memory_context = "\n".join(f"- {m['content']}" for m in memories)

    try:
        plan_data = await plan(request, memory_context)
    except Exception as exc:
        await finish_task(task_id)
        _log(task_id, f"Planning failed: {exc}", "error")
        await bus.publish("task_failed", {"task_id": task_id, "error": str(exc)})
        return {
            "task_id": task_id,
            "ok": False,
            "error": f"Could not create a plan: {exc}",
            "final": f"I could not plan this task: {exc}",
            "results": [],
            "verification": {"performed": False},
        }

    await bus.publish("task_planned", {"task_id": task_id, "plan": plan_data})
    # execute_plan() owns the cancellation contract: it detects the stop flag
    # before the first step and reports the task as cancelled.
    outcome = await execute_plan(plan_data, request, task_id=task_id, verify=verify)
    remember_conversation(session_id, "assistant", outcome["final"], agent="orchestrator")
    return outcome
