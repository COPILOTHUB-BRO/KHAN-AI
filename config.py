"""KHAN AI configuration.

Secrets are stored in a local SQLite-backed settings store, optionally seeded
from environment variables. Nothing is ever hardcoded.
"""

from __future__ import annotations

import json
import os
import threading
from dataclasses import dataclass, field, asdict
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent.parent

# Load the local .env file (if any) so provider keys survive a database reset.
# Local values win over injected environment variables: the .env file is the
# operator's explicit choice for this machine.
try:  # pragma: no cover - optional dependency
    from dotenv import load_dotenv

    load_dotenv(BASE_DIR / ".env", override=True)
except Exception:  # pragma: no cover
    pass


def _read_env_file(path: Path) -> dict[str, str]:
    """Parse a .env file into a dict (KEY=value, # comments)."""
    values: dict[str, str] = {}
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return values
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, _, value = line.partition("=")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        values[name.strip()] = value
    return values


def google_api_key() -> str:
    """Resolve the Google AI Studio key.

    Order: the dedicated operator key file, then the dedicated environment
    variable, then the local .env file, then the injected process environment,
    and finally the settings store. The files are re-read on every call so a
    key edited on disk is picked up immediately.
    """
    env_values = _read_env_file(BASE_DIR / ".env")
    key_values = _read_env_file(BASE_DIR / ".khanai-voice.env")
    for values, names in (
        (key_values, ("KHANAI_GOOGLE_STUDIO_KEY", "KHANAI_GEMINI_API_KEY")),
        (env_values, ("KHANAI_GOOGLE_STUDIO_KEY", "KHANAI_GEMINI_API_KEY")),
    ):
        for name in names:
            value = values.get(name)
            if value:
                return value
    for name in ("KHANAI_GOOGLE_STUDIO_KEY", "KHANAI_GEMINI_API_KEY"):
        value = os.environ.get(name)
        if value:
            return value
    return str(get_settings().get("gemini_api_key") or "")


# Values declared in the local .env file. They are the operator's explicit
# choice and therefore take precedence over anything injected at runtime.
ENV_FILE_VALUES = _read_env_file(BASE_DIR / ".env")

DATA_DIR = Path(os.environ.get("KHANAI_DATA_DIR", BASE_DIR / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "khanai.db"

SECRET_KEYS = {
    "gemini_api_key",
    "nvidia_api_key",
    "openai_api_key",
    "ollama_base_url",
    "custom_base_url",
    "custom_api_key",
    "elevenlabs_api_key",
}

DEFAULT_SETTINGS: dict[str, Any] = {
    "llm_provider": "nvidia",
    "gemini_model": "gemini-2.0-flash",
    "nvidia_model": "nvidia/llama-3.1-nemotron-70b-instruct",
    "ollama_model": "llama3.1",
    "custom_model": "gpt-4o-mini",
    "openai_model": "gpt-4o-mini",
    "temperature": 0.3,
    "max_tokens": 4096,
    "voice_enabled": True,
    "tts_enabled": True,
    "wake_word": "khan",
    "tts_rate": 175,
    "tts_volume": 1.0,
    "stt_language": "en-US",
    # ElevenLabs voice engine
    "elevenlabs_voice_id": "21m00Tcm4TlvDq8ikWAM",
    "elevenlabs_model": "eleven_multilingual_v2",
    "elevenlabs_stt_model": "scribe_v1",
    # Google AI Studio voice engine (Gemini TTS + transcribe)
    "gemini_voice_id": "Kore",
    "gemini_tts_model": "gemini-2.5-flash-preview-tts",
    "gemini_stt_model": "gemini-3.5-transcribe",
    # Free, key-less Edge neural voices (default). Use "gemini" or "elevenlabs".
    "tts_engine": "edge",
    "edge_voice": "en-US-AriaNeural",
    "auto_approve_low_risk": True,
    "auto_approve_medium_risk": True,
    "allow_high_risk": False,
    "browser_headless": False,
    "sandbox_mode": True,
}

# Environment variable fallbacks (env wins over stored value at read time).
ENV_MAP = {
    "gemini_api_key": "KHANAI_GEMINI_API_KEY",
    "nvidia_api_key": "KHANAI_NVIDIA_API_KEY",
    "openai_api_key": "KHANAI_OPENAI_API_KEY",
    "custom_api_key": "KHANAI_CUSTOM_API_KEY",
    "custom_base_url": "KHANAI_CUSTOM_BASE_URL",
    "ollama_base_url": "KHANAI_OLLAMA_BASE_URL",
    "elevenlabs_api_key": "KHANAI_ELEVENLABS_API_KEY",
}


@dataclass
class Settings:
    values: dict[str, Any] = field(default_factory=dict)

    def get(self, key: str, default: Any = None) -> Any:
        env_key = ENV_MAP.get(key)
        if env_key:
            local = ENV_FILE_VALUES.get(env_key)
            if local:
                return local
            if os.environ.get(env_key):
                return os.environ[env_key]
        return self.values.get(key, DEFAULT_SETTINGS.get(key, default))

    def set(self, key: str, value: Any) -> None:
        self.values[key] = value

    def is_secret(self, key: str) -> bool:
        return key in SECRET_KEYS

    def public(self) -> dict[str, Any]:
        """Settings safe to send to the UI: secrets are masked."""
        out: dict[str, Any] = {}
        keys = set(DEFAULT_SETTINGS) | set(SECRET_KEYS) | set(self.values)
        for key in keys:
            if self.is_secret(key):
                val = self.get(key, "")
                out[key] = bool(val)
                out[f"{key}_hint"] = _mask(val) if val else ""
            elif key in DEFAULT_SETTINGS:
                out[key] = self.get(key, DEFAULT_SETTINGS[key])
            else:
                out[key] = self.values.get(key)
        return out

    def update(self, patch: dict[str, Any]) -> None:
        for key, value in patch.items():
            self.set(key, value)


def _mask(value: Any) -> str:
    text = str(value or "")
    if not text:
        return ""
    if len(text) <= 8:
        return "*" * len(text)
    return f"{text[:4]}...{text[-4:]}"


_lock = threading.Lock()
_settings: Settings | None = None


def get_settings(refresh: bool = False) -> Settings:
    global _settings
    with _lock:
        if _settings is None or refresh:
            _settings = Settings(values=_load_settings())
        return _settings


def _load_settings() -> dict[str, Any]:
    from .db import get_connection

    try:
        row = get_connection().execute(
            "SELECT value FROM settings WHERE key = 'app'"
        ).fetchone()
    except Exception:
        return {}
    if not row:
        return {}
    try:
        return json.loads(row["value"])
    except json.JSONDecodeError:
        return {}


def save_settings(values: dict[str, Any]) -> None:
    from .db import get_connection

    settings = get_settings()
    settings.update(values)
    payload = json.dumps(settings.values)
    with _lock:
        conn = get_connection()
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('app', ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (payload,),
        )
        conn.commit()


def public_settings() -> dict[str, Any]:
    return get_settings().public()
