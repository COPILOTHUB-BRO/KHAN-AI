"""Controlled self-improvement.

KHAN AI reviews its own failed runs, detects recurring error patterns and
proposes concrete workflow improvements. Changes are only *proposed* and stored
in memory - security controls and permissions are never modified automatically.
"""

from __future__ import annotations

import json
import re
from collections import Counter
from typing import Any

from .db import get_connection
from .memory import add_memory, list_memories

# Actions that must never be changed automatically.
PROTECTED_AREAS = {
    "permissions",
    "allow_high_risk",
    "auto_approve_low_risk",
    "auto_approve_medium_risk",
    "security",
    "api_key",
    "gemini_api_key",
    "nvidia_api_key",
    "openai_api_key",
    "custom_api_key",
}

ERROR_PATTERNS = [
    (r"command timed out", "Long-running command", "Run long commands with a longer timeout or split them into smaller steps."),
    (r"File not found", "Missing path", "Resolve the absolute path first with list_directory or search_files."),
    (r"No module named", "Missing dependency", "Install the missing package before running the project."),
    (r"playwright.*not installed", "Missing browser engine", "Run: python -m playwright install chromium"),
    (r"pyautogui is not installed", "Missing desktop dependency", "Run: pip install pyautogui pywin32"),
    (r"requires user approval", "Approval gate hit", "Explain the action to the user up front so it can be approved in one pass."),
    (r"connection error|ConnectError|ReadTimeout", "Network failure", "Retry once with a shorter timeout and report honestly if it still fails."),
    (r"exceeded .* steps", "Agent loop", "Break the task into smaller steps and cap each step's scope."),
    (r"PermissionError", "Permission denied", "Use a user-writable path such as the user's Documents folder."),
]


def analyze_failures(limit: int = 100) -> dict[str, Any]:
    """Scan recent tasks and activity for recurring failure patterns."""
    conn = get_connection()
    tasks = conn.execute(
        "SELECT * FROM tasks WHERE status != 'completed' ORDER BY created_at DESC LIMIT ?",
        (limit,),
    ).fetchall()
    logs = conn.execute(
        "SELECT * FROM activity_log WHERE level = 'error' ORDER BY id DESC LIMIT ?",
        (limit * 2,),
    ).fetchall()

    findings: Counter[str] = Counter()
    examples: dict[str, str] = {}

    def observe(text: str) -> None:
        if not text:
            return
        for pattern, label, fix in ERROR_PATTERNS:
            if re.search(pattern, text, re.IGNORECASE):
                findings[label] += 1
                examples.setdefault(label, text[:300])

    for row in tasks:
        observe(row["error"] or "")
        observe(row["result_json"] or "")
    for row in logs:
        observe(row["message"] or "")
        observe(row["detail"] or "")

    suggestions = []
    for label, count in findings.most_common():
        fix = next(f for _, l, f in ERROR_PATTERNS if l == label)
        suggestions.append(
            {
                "issue": label,
                "occurrences": count,
                "suggestion": fix,
                "example": examples.get(label, ""),
            }
        )

    return {
        "failed_tasks": len(tasks),
        "error_events": len(logs),
        "patterns": suggestions,
        "protected_areas": sorted(PROTECTED_AREAS),
    }


def propose_improvements(auto_store: bool = True) -> dict[str, Any]:
    """Analyze failures and (optionally) remember the proposals."""
    analysis = analyze_failures()
    stored: list[int] = []
    if auto_store:
        for item in analysis["patterns"]:
            memory = add_memory(
                f"Workflow improvement: {item['issue']} (seen {item['occurrences']}x). {item['suggestion']}",
                category="improvement",
                keywords=item["issue"],
                source="self_improvement",
            )
            stored.append(memory["id"])
    return {"analysis": analysis, "stored": stored}


def known_improvements() -> list[dict[str, Any]]:
    return list_memories("improvement", limit=100)


def apply_improvement(memory_id: int) -> dict[str, Any]:
    """Adopt a stored improvement.

    Only workflow guidance can be adopted; anything touching permissions or
    secrets is refused so the agent can never weaken its own security.
    """
    conn = get_connection()
    row = conn.execute("SELECT * FROM memories WHERE id = ?", (memory_id,)).fetchone()
    if row is None:
        return {"ok": False, "error": "Improvement not found"}
    content = row["content"].lower()
    for protected in PROTECTED_AREAS:
        if protected in content:
            return {
                "ok": False,
                "error": f"Refused: '{protected}' is a protected area and cannot be changed automatically.",
            }
    conn.execute(
        "UPDATE memories SET source = 'adopted', updated_at = datetime('now') WHERE id = ?",
        (memory_id,),
    )
    conn.commit()
    return {"ok": True, "adopted": memory_id, "content": row["content"]}
