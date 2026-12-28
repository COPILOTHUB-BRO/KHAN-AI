"""Permission system: risk classification and approval gating."""

from __future__ import annotations

import asyncio
import json
from dataclasses import dataclass
from typing import Any

from .db import get_connection
from .config import get_settings

LOW = "low"
MEDIUM = "medium"
HIGH = "high"

HIGH_RISK_ACTIONS = {
    "delete_path",
    "delete_file",
    "run_admin_command",
    "send_email",
    "publish_content",
    "make_purchase",
    "change_security_settings",
    "execute_privileged",
    "overwrite_system_file",
    "install_system_software",
    "make_payment",
    "send_message",
    "commit_and_push",
}

MEDIUM_RISK_ACTIONS = {
    "write_file",
    "edit_file",
    "move_path",
    "create_folder",
    "run_command",
    "install_package",
    "download_file",
    "form_submit",
    "run_project",
}


@dataclass
class RiskDecision:
    risk: str
    action: str
    requires_approval: bool
    reason: str = ""


def classify(action: str, arguments: dict[str, Any] | None = None) -> RiskDecision:
    arguments = arguments or {}
    if action in HIGH_RISK_ACTIONS:
        return RiskDecision(HIGH, action, True, "High-risk action requires explicit approval")
    if action in MEDIUM_RISK_ACTIONS:
        return RiskDecision(MEDIUM, action, False, "Medium-risk action is logged and reversible")
    return RiskDecision(LOW, action, False, "Low-risk read-only action")


def requires_approval(action: str, arguments: dict[str, Any] | None = None) -> bool:
    decision = classify(action, arguments)
    settings = get_settings()
    if decision.risk == HIGH:
        return not bool(settings.get("allow_high_risk"))
    if decision.risk == MEDIUM:
        return not bool(settings.get("auto_approve_medium_risk"))
    return not bool(settings.get("auto_approve_low_risk"))


def request_approval(
    task_id: str | None,
    action: str,
    arguments: dict[str, Any] | None = None,
    risk: str | None = None,
) -> dict[str, Any]:
    risk = risk or classify(action, arguments).risk
    conn = get_connection()
    cur = conn.execute(
        "INSERT INTO approvals (task_id, action, risk, arguments_json) VALUES (?,?,?,?)",
        (task_id, action, risk, json.dumps(arguments or {})),
    )
    conn.commit()
    return {
        "id": cur.lastrowid,
        "task_id": task_id,
        "action": action,
        "risk": risk,
        "arguments": arguments or {},
        "status": "pending",
    }


def resolve_approval(approval_id: int, approved: bool) -> dict[str, Any] | None:
    conn = get_connection()
    conn.execute(
        "UPDATE approvals SET status = ?, resolved_at = datetime('now') WHERE id = ?",
        ("approved" if approved else "rejected", approval_id),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM approvals WHERE id = ?", (approval_id,)).fetchone()
    return dict(row) if row else None


def approved_matching(action: str, arguments: dict[str, Any] | None = None) -> int | None:
    """Return the id of a previously approved request matching this action."""
    conn = get_connection()
    rows = conn.execute(
        "SELECT id, arguments_json FROM approvals WHERE status = 'approved' AND action = ? "
        "ORDER BY id DESC LIMIT 20",
        (action,),
    ).fetchall()
    for row in rows:
        try:
            stored = json.loads(row["arguments_json"] or "{}")
        except json.JSONDecodeError:
            continue
        stored = {k: v for k, v in stored.items() if not k.startswith("_")}
        if stored == (arguments or {}):
            return int(row["id"])
    return None


def list_approvals(status: str | None = "pending") -> list[dict[str, Any]]:
    conn = get_connection()
    if status:
        rows = conn.execute(
            "SELECT * FROM approvals WHERE status = ? ORDER BY id DESC", (status,)
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM approvals ORDER BY id DESC").fetchall()
    out = []
    for row in rows:
        item = dict(row)
        try:
            item["arguments"] = json.loads(item.pop("arguments_json") or "{}")
        except json.JSONDecodeError:
            item["arguments"] = {}
        out.append(item)
    return out
