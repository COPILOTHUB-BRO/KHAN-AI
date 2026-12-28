"""Timers and reminders.

A timer is stored in SQLite and fires through the live event bus, so the app
shows a notification in real time instead of only reading a list afterwards.
The scheduler is a single asyncio task started with the server.
"""

from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timedelta
from typing import Any

from .db import get_connection
from .events import bus

SCHEMA = """
CREATE TABLE IF NOT EXISTS timers (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL DEFAULT '',
    seconds INTEGER NOT NULL,
    due_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    fired_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_timers_status ON timers(status);
"""

_scheduler: asyncio.Task | None = None


def _ensure_schema() -> None:
    conn = get_connection()
    conn.executescript(SCHEMA)
    conn.commit()


def _parse_dt(value: str) -> datetime | None:
    if not value:
        return None
    for fmt in ("%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%S"):
        try:
            return datetime.strptime(value, fmt)
        except ValueError:
            continue
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        return None


def _format_dt(value: datetime) -> str:
    return value.strftime("%Y-%m-%d %H:%M:%S.%f")


def add_timer(label: str, seconds: int) -> dict[str, Any]:
    """Create a timer that fires after ``seconds``."""
    _ensure_schema()
    seconds = max(1, int(seconds))
    timer_id = uuid.uuid4().hex[:12]
    due = datetime.now() + timedelta(seconds=seconds)
    conn = get_connection()
    conn.execute(
        "INSERT INTO timers (id, label, seconds, due_at, status) VALUES (?,?,?,?,'pending')",
        (timer_id, label.strip()[:200], seconds, _format_dt(due)),
    )
    conn.commit()
    return {
        "ok": True,
        "id": timer_id,
        "label": label.strip(),
        "seconds": seconds,
        "due_at": _format_dt(due),
        "status": "pending",
    }


def list_timers(status: str | None = None) -> list[dict[str, Any]]:
    _ensure_schema()
    conn = get_connection()
    if status:
        rows = conn.execute(
            "SELECT * FROM timers WHERE status = ? ORDER BY due_at ASC", (status,)
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM timers ORDER BY due_at ASC LIMIT 100").fetchall()
    out = []
    for row in rows:
        item = dict(row)
        due = _parse_dt(item.get("due_at") or "")
        item["remaining_seconds"] = max(0, int((due - datetime.now()).total_seconds())) if due else 0
        out.append(item)
    return out


def cancel_timer(timer_id: str) -> dict[str, Any]:
    _ensure_schema()
    conn = get_connection()
    row = conn.execute("SELECT * FROM timers WHERE id = ?", (timer_id,)).fetchone()
    if not row:
        return {"ok": False, "error": f"Timer {timer_id} was not found"}
    if row["status"] != "pending":
        return {"ok": False, "error": f"Timer {timer_id} already {row['status']}"}
    conn.execute("UPDATE timers SET status = 'cancelled' WHERE id = ?", (timer_id,))
    conn.commit()
    return {"ok": True, "id": timer_id, "status": "cancelled"}


def due_timers() -> list[dict[str, Any]]:
    _ensure_schema()
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM timers WHERE status = 'pending' ORDER BY due_at ASC"
    ).fetchall()
    now = datetime.now()
    out = []
    for row in rows:
        item = dict(row)
        due = _parse_dt(item.get("due_at") or "")
        if due is None or due <= now:
            out.append(item)
    return out


async def fire_due_timers() -> int:
    """Fire every timer whose deadline passed. Returns how many fired."""
    fired = 0
    for timer in due_timers():
        conn = get_connection()
        conn.execute(
            "UPDATE timers SET status = 'fired', fired_at = datetime('now') WHERE id = ?",
            (timer["id"],),
        )
        conn.commit()
        fired += 1
        await bus.publish(
            "timer_fired",
            {
                "id": timer["id"],
                "label": timer["label"] or "Reminder",
                "seconds": timer["seconds"],
                "message": f"Reminder: {timer['label'] or 'timer finished'}",
            },
        )
    return fired


async def _loop() -> None:
    while True:
        try:
            await fire_due_timers()
        except asyncio.CancelledError:
            raise
        except Exception:  # pragma: no cover - the scheduler must never die
            pass
        await asyncio.sleep(1)


def start_scheduler() -> None:
    """Start the background timer scheduler (idempotent)."""
    global _scheduler
    if _scheduler is not None and not _scheduler.done():
        return
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    _scheduler = loop.create_task(_loop())


async def stop_scheduler() -> None:
    global _scheduler
    if _scheduler is not None:
        _scheduler.cancel()
        try:
            await _scheduler
        except (asyncio.CancelledError, Exception):
            pass
        _scheduler = None
