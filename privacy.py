"""Privacy scrubbing.

Anything that leaves the machine for a model provider is scrubbed first: API
keys, bearer tokens, card numbers, OTPs and passwords are replaced with a
placeholder so a cloud model never receives the user's secrets.
"""

from __future__ import annotations

import re
from typing import Any

PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bsk-[A-Za-z0-9_\-]{16,}"), "[REDACTED_API_KEY]"),
    (re.compile(r"\bnvapi-[A-Za-z0-9_\-]{16,}"), "[REDACTED_API_KEY]"),
    (re.compile(r"\bAIza[0-9A-Za-z_\-]{20,}"), "[REDACTED_API_KEY]"),
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{16,}"), "[REDACTED_TOKEN]"),
    (re.compile(r"\bxox[baprs]-[A-Za-z0-9\-]{10,}"), "[REDACTED_TOKEN]"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "[REDACTED_AWS_KEY]"),
    (re.compile(r"\bBearer\s+[A-Za-z0-9._\-]{20,}"), "Bearer [REDACTED_TOKEN]"),
    (re.compile(r"\b(?:\d[ -]?){12,18}\d\b"), "[REDACTED_CARD_NUMBER]"),
    (
        re.compile(
            r"(?i)\b(password|passwd|pin|otp|one[- ]time[- ]password|cvv)\b\s*[:=]\s*\S+"
        ),
        r"\1=[REDACTED_SECRET]",
    ),
]

REDACTION_MARKER = "[REDACTED"


def scrub(text: str) -> str:
    """Replace secrets in a piece of text with placeholders."""
    if not text:
        return text
    out = text
    for pattern, replacement in PATTERNS:
        out = pattern.sub(replacement, out)
    return out


def contains_secret(text: str) -> bool:
    return REDACTION_MARKER in scrub(text)


def scrub_messages(messages: list[Any]) -> list[Any]:
    """Return a copy of the message list with secrets removed.

    Only user and tool messages are scrubbed: the system prompt is trusted and
    the assistant's own words never contain the user's raw secrets.
    """
    import copy

    out = []
    for message in messages:
        content = getattr(message, "content", None)
        role = getattr(message, "role", "")
        if isinstance(content, str) and role in {"user", "tool"}:
            cleaned = scrub(content)
            if cleaned != content:
                clone = copy.copy(message)
                try:
                    clone.content = cleaned
                except (AttributeError, TypeError):
                    pass
                out.append(clone)
                continue
        out.append(message)
    return out
