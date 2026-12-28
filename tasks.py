"""Runtime task registry.

The orchestrator runs long chains of tool calls. To let the operator hit
"Stop" (or the emergency stop) from the app, every running task id is tracked
here and checked between steps and between tool calls. Cancellation is
cooperative: the task finishes the step it is in, then unwinds without starting
the next one.

Three states are tracked per task id:

``active``   the task was accepted and has not finished yet (it may still be
             planning, so a Stop pressed during planning is honoured too).
``running``  the task is currently executing its plan steps.
``cancelled`` a Stop was requested; the task unwinds at the next checkpoint.

Cancellation flags expire on their own so a stale id from a task that already
finished cannot block a later task by accident.
"""

from __future__ import annotations

import asyncio
import time
from typing import Any

# How long a cancellation flag stays valid. Long enough to cover a full plan,
# short enough that a stale id never blocks new work.
CANCEL_TTL_SECONDS = 900.0

_cancelled: dict[str, float] = {}
_running: set[str] = set()
_active: set[str] = set()
_lock = asyncio.Lock()


class TaskCancelled(Exception):
    """Raised when a task is cancelled by the operator."""


def _prune(now: float) -> None:
    expired = [task_id for task_id, stamp in _cancelled.items() if now - stamp > CANCEL_TTL_SECONDS]
    for task_id in expired:
        _cancelled.pop(task_id, None)


async def register_task(task_id: str) -> None:
    """Mark a task as executing. Keeps an existing cancellation flag."""
    async with _lock:
        _prune(time.monotonic())
        _running.add(task_id)
        _active.add(task_id)


async def start_task(task_id: str) -> None:
    """Mark a task as accepted, before it starts planning."""
    async with _lock:
        _prune(time.monotonic())
        _active.add(task_id)


async def finish_task(task_id: str) -> None:
    """Mark a task as finished and clear its cancellation flag."""
    async with _lock:
        _running.discard(task_id)
        _active.discard(task_id)
        _cancelled.pop(task_id, None)


async def cancel_task(task_id: str) -> bool:
    """Cancel one task. Returns True when it was still running."""
    async with _lock:
        _prune(time.monotonic())
        was_running = task_id in _running
        _cancelled[task_id] = time.monotonic()
        return was_running


async def clear_task(task_id: str) -> None:
    """Forget a task (called once it finished normally)."""
    async with _lock:
        _cancelled.pop(task_id, None)


async def cancel_all() -> list[str]:
    """Emergency stop: cancel every task that is active right now.

    New tasks can still be started afterwards - the emergency stop halts the
    work in flight, it does not disable the assistant.
    """
    async with _lock:
        _prune(time.monotonic())
        ids = sorted(_active)
        now = time.monotonic()
        for task_id in ids:
            _cancelled[task_id] = now
    return ids


async def resume_all() -> list[str]:
    """Clear every cancellation flag.

    Used to re-arm the assistant after an emergency stop. The running tasks
    themselves are not resurrected - they have already unwound - but new tasks
    are allowed to run again.
    """
    async with _lock:
        ids = sorted(_cancelled)
        _cancelled.clear()
    return ids


async def reset() -> None:
    """Forget every task. Used by the test suite to isolate cases."""
    async with _lock:
        _cancelled.clear()
        _running.clear()
        _active.clear()


def is_cancelled(task_id: str | None) -> bool:
    if not task_id:
        return False
    stamp = _cancelled.get(task_id)
    if stamp is None:
        return False
    if time.monotonic() - stamp > CANCEL_TTL_SECONDS:
        _cancelled.pop(task_id, None)
        return False
    return True


def raise_if_cancelled(task_id: str | None) -> None:
    if is_cancelled(task_id):
        raise TaskCancelled(f"Task {task_id} was stopped by the operator.")


def cancelled_tasks() -> list[str]:
    _prune(time.monotonic())
    return sorted(_cancelled)


def running_tasks() -> list[str]:
    return sorted(_running)


def active_tasks() -> list[str]:
    return sorted(_active)


def describe() -> dict[str, Any]:
    return {
        "cancelled": cancelled_tasks(),
        "running": running_tasks(),
        "active": active_tasks(),
    }
