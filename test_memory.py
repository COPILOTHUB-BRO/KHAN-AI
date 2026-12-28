from __future__ import annotations

from khanai.memory import (
    add_memory,
    delete_memory,
    list_memories,
    search_memories,
    update_memory,
)


def test_add_and_list_memory():
    memory = add_memory("User likes concise answers", category="preference")
    assert memory["id"]
    listed = list_memories()
    assert any(m["content"] == "User likes concise answers" for m in listed)


def test_semantic_search_finds_related_memory():
    add_memory("User works on a Python desktop assistant project", category="project")
    add_memory("User prefers dark mode interface", category="preference")
    results = search_memories("python assistant")
    assert results
    assert "Python desktop assistant" in results[0]["content"]


def test_update_and_delete_memory():
    memory = add_memory("Temporary note")
    updated = update_memory(memory["id"], content="Edited note", category="task")
    assert updated["content"] == "Edited note"
    assert updated["category"] == "task"
    assert delete_memory(memory["id"]) is True
    assert not any(m["id"] == memory["id"] for m in list_memories())
