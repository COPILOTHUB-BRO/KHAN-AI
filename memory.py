"""Persistent long-term memory with semantic (embedding) search."""

from __future__ import annotations

import hashlib
import json
import math
import re
from typing import Any

from .db import get_connection

CATEGORIES = ("preference", "project", "conversation", "task", "decision", "improvement", "general")

STOPWORDS = {
    "the", "a", "an", "and", "or", "of", "to", "in", "for", "on", "with", "is",
    "are", "was", "were", "be", "it", "this", "that", "my", "i", "you", "we",
}


def _tokens(text: str) -> list[str]:
    words = re.findall(r"[a-z0-9]+", text.lower())
    return [w for w in words if w not in STOPWORDS and len(w) > 2]


def _hash_embedding(text: str, dim: int = 128) -> list[float]:
    """Deterministic hashing embedding.

    A real embedding model can be plugged in later; this keeps semantic-ish
    search working offline with zero dependencies.
    """
    vec = [0.0] * dim
    for token in _tokens(text):
        digest = hashlib.sha256(token.encode("utf-8")).digest()
        for i in range(min(dim // 4, len(digest) // 2)):
            idx = int.from_bytes(digest[i * 2 : i * 2 + 2], "big") % dim
            sign = 1.0 if digest[i * 2 + 1] % 2 == 0 else -1.0
            vec[idx] += sign
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]


def _cosine(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def add_memory(
    content: str,
    category: str = "general",
    keywords: str = "",
    source: str = "user",
) -> dict[str, Any]:
    if category not in CATEGORIES:
        category = "general"
    conn = get_connection()
    cur = conn.execute(
        "INSERT INTO memories (category, content, keywords, source) VALUES (?,?,?,?)",
        (category, content.strip(), keywords, source),
    )
    memory_id = cur.lastrowid
    vector = _hash_embedding(f"{content} {keywords}")
    conn.execute(
        "INSERT INTO embeddings (memory_id, vector, dim) VALUES (?,?,?)",
        (memory_id, json.dumps(vector), len(vector)),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM memories WHERE id = ?", (memory_id,)).fetchone()
    return dict(row)


def list_memories(category: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
    conn = get_connection()
    if category:
        rows = conn.execute(
            "SELECT * FROM memories WHERE category = ? ORDER BY id DESC LIMIT ?",
            (category, limit),
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM memories ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
    return [dict(r) for r in rows]


def update_memory(memory_id: int, **fields: Any) -> dict[str, Any] | None:
    allowed = {"category", "content", "keywords", "source"}
    updates = {k: v for k, v in fields.items() if k in allowed and v is not None}
    if not updates:
        return None
    conn = get_connection()
    sets = ", ".join(f"{k} = ?" for k in updates)
    conn.execute(
        f"UPDATE memories SET {sets}, updated_at = datetime('now') WHERE id = ?",
        (*updates.values(), memory_id),
    )
    if "content" in updates or "keywords" in updates:
        row = conn.execute("SELECT * FROM memories WHERE id = ?", (memory_id,)).fetchone()
        if row:
            vector = _hash_embedding(f"{row['content']} {row['keywords']}")
            conn.execute(
                "UPDATE embeddings SET vector = ?, dim = ? WHERE memory_id = ?",
                (json.dumps(vector), len(vector), memory_id),
            )
    conn.commit()
    row = conn.execute("SELECT * FROM memories WHERE id = ?", (memory_id,)).fetchone()
    return dict(row) if row else None


def delete_memory(memory_id: int) -> bool:
    conn = get_connection()
    conn.execute("DELETE FROM embeddings WHERE memory_id = ?", (memory_id,))
    cur = conn.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
    conn.commit()
    return cur.rowcount > 0


def search_memories(query: str, limit: int = 10) -> list[dict[str, Any]]:
    """Semantic search blending vector similarity with keyword overlap."""
    conn = get_connection()
    query_vec = _hash_embedding(query)
    query_tokens = set(_tokens(query))
    rows = conn.execute(
        "SELECT m.*, e.vector FROM memories m "
        "LEFT JOIN embeddings e ON e.memory_id = m.id"
    ).fetchall()
    scored: list[tuple[float, dict[str, Any]]] = []
    for row in rows:
        item = dict(row)
        score = 0.0
        if item.get("vector"):
            try:
                score += _cosine(query_vec, json.loads(item["vector"]))
            except json.JSONDecodeError:
                pass
        memory_tokens = set(_tokens(f"{item['content']} {item['keywords']}"))
        if memory_tokens and query_tokens:
            overlap = len(query_tokens & memory_tokens) / len(query_tokens)
            score += overlap * 0.5
        if score > 0.01:
            item["score"] = round(score, 4)
            scored.append((score, item))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [item for _, item in scored[:limit]]


def remember_conversation(session_id: str, role: str, content: str, agent: str | None = None) -> None:
    conn = get_connection()
    conn.execute(
        "INSERT INTO conversations (session_id, role, content, agent) VALUES (?,?,?,?)",
        (session_id, role, content, agent),
    )
    conn.commit()


def get_conversation(session_id: str, limit: int = 100) -> list[dict[str, Any]]:
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM conversations WHERE session_id = ? ORDER BY id ASC LIMIT ?",
        (session_id, limit),
    ).fetchall()
    return [dict(r) for r in rows]


def list_sessions(limit: int = 50) -> list[dict[str, Any]]:
    conn = get_connection()
    rows = conn.execute(
        "SELECT session_id, COUNT(*) AS messages, MAX(created_at) AS updated_at "
        "FROM conversations GROUP BY session_id ORDER BY updated_at DESC LIMIT ?",
        (limit,),
    ).fetchall()
    return [dict(r) for r in rows]


def clear_memories() -> int:
    conn = get_connection()
    cur = conn.execute("DELETE FROM embeddings")
    conn.execute("DELETE FROM memories")
    conn.commit()
    return cur.rowcount
