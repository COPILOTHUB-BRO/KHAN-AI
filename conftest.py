"""Shared pytest fixtures: isolated data dir and no network calls."""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

# Must be set before any khanai module is imported so the DB path is isolated.
_TMP_DATA_DIR = tempfile.mkdtemp(prefix="khanai-test-")
os.environ["KHANAI_DATA_DIR"] = _TMP_DATA_DIR
for _key in (
    "KHANAI_GEMINI_API_KEY",
    "KHANAI_NVIDIA_API_KEY",
    "KHANAI_OPENAI_API_KEY",
    "KHANAI_CUSTOM_API_KEY",
):
    os.environ.pop(_key, None)


@pytest.fixture(scope="session", autouse=True)
def isolated_data_dir():
    yield _TMP_DATA_DIR


@pytest.fixture(autouse=True)
def clean_database(isolated_data_dir):
    import khanai.db as db

    conn = db.get_connection()
    for table in (
        "memories",
        "embeddings",
        "conversations",
        "tasks",
        "activity_log",
        "approvals",
        "settings",
    ):
        conn.execute(f"DELETE FROM {table}")
    conn.commit()
    import khanai.config as config

    config.get_settings(refresh=True)
    yield
