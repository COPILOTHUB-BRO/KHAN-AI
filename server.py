"""FastAPI application: REST API, WebSocket live feed, static frontend hosting."""

from __future__ import annotations

import asyncio
import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Body, FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException
from pydantic import BaseModel, Field

from .agents import agent_catalog
from .config import DATA_DIR, get_settings, public_settings, save_settings
from .db import get_connection
from .events import bus
from .llm import ChatMessage, available_providers, complete
from .llm.providers import build_provider
from .memory import (
    add_memory,
    clear_memories,
    delete_memory,
    get_conversation,
    list_memories,
    list_sessions,
    search_memories,
    update_memory,
)
from .orchestrator import handle_request
from .permissions import list_approvals, resolve_approval
from .tools.registry import invoke, tool_specs
from .tools.system import system_snapshot

@asynccontextmanager
async def _lifespan(_app: FastAPI):
    """Start the background timer scheduler with the server."""
    from .timers import start_scheduler, stop_scheduler

    start_scheduler()
    try:
        yield
    finally:
        await stop_scheduler()


app = FastAPI(title="KHAN AI", version="0.2.0", lifespan=_lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------------------------------- models


class ChatRequest(BaseModel):
    message: str
    session_id: str = "default"


class CommandRequest(BaseModel):
    command: str
    session_id: str = "default"


class PlanRequest(BaseModel):
    request: str


class MemoryRequest(BaseModel):
    content: str
    category: str = "general"
    keywords: str = ""


class MemoryUpdate(BaseModel):
    category: str | None = None
    content: str | None = None
    keywords: str | None = None


class SettingsPatch(BaseModel):
    values: dict[str, Any] = Field(default_factory=dict)


class ToolRequest(BaseModel):
    name: str
    arguments: dict[str, Any] = Field(default_factory=dict)


class ApprovalRequest(BaseModel):
    approved: bool


# --------------------------------------------------------------------------- health & system


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {
        "ok": True,
        "app": "KHAN AI",
        "tagline": "Think. Execute. Create. Control.",
        "providers": available_providers(),
    }


@app.get("/api/system")
async def system_status() -> dict[str, Any]:
    return system_snapshot()


@app.get("/api/agents")
async def agents() -> dict[str, Any]:
    return {"agents": agent_catalog()}


@app.get("/api/tools")
async def tools() -> dict[str, Any]:
    return {"tools": tool_specs()}


@app.get("/api/capabilities")
async def capabilities() -> dict[str, Any]:
    """What KHAN AI can actually do.

    Built from the live tool registry and the agent catalogue so the answer is
    always the real capability set of this installation, never a canned list.
    """
    specs = tool_specs()
    agents = agent_catalog()
    by_agent: dict[str, list[dict[str, Any]]] = {}
    for spec in specs:
        by_agent.setdefault(str(spec.get("agent") or "general"), []).append(spec)
    return {
        "capabilities": [
            {
                "id": agent["id"],
                "title": agent["title"],
                "description": agent["description"],
                "tools": [
                    {
                        "name": tool["name"],
                        "description": tool["description"],
                        "parameters": tool.get("parameters", {}),
                    }
                    for tool in by_agent.get(agent["id"], [])
                ],
            }
            for agent in agents
        ],
        "tool_count": len(specs),
        "agent_count": len(agents),
    }


# --------------------------------------------------------------------------- chat & tasks

CAPABILITY_BLOCK_START = "<khan_capabilities>"
CAPABILITY_BLOCK_END = "</khan_capabilities>"


def _human_reply(text: str) -> str:
    """Turn an agent-protocol payload into a sentence a human can read.

    Some providers echo the internal agent protocol back as JSON. The user
    must never see ``{"thought": ..., "final": ...}`` - only the final line.
    """
    stripped = text.strip()
    if not stripped.startswith("{"):
        return stripped
    try:
        payload = json.loads(stripped)
    except (json.JSONDecodeError, ValueError):
        return stripped
    if not isinstance(payload, dict):
        return stripped
    for key in ("final", "answer", "reply", "text", "content"):
        value = payload.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return stripped


@app.post("/api/chat")
async def chat(req: ChatRequest) -> dict[str, Any]:
    """Human-like conversation.

    Unlike ``/api/task/run`` this does not execute tools - it is KHAN AI
    talking to the user the way a competent colleague would: in the user's
    own language, using long-term memory, and honest about its limits.
    """
    from .memory import remember_conversation
    from .persona import CAPABILITY_QUESTION_HINTS, PERSONA, capability_answer

    history = get_conversation(req.session_id, limit=24)
    memories = search_memories(req.message, limit=5)

    system = PERSONA
    if memories:
        facts = "\n".join(f"- {m['content']}" for m in memories)
        system += f"\n\nWhat you remember about this user:\n{facts}"

    lowered = req.message.lower()
    if any(hint in lowered for hint in CAPABILITY_QUESTION_HINTS):
        caps = await capabilities()
        system += (
            "\n\nYou can describe your own capabilities. The live capability list of this "
            "installation is:\n"
            f"{CAPABILITY_BLOCK_START}\n"
            + "\n".join(
                f"- {entry['title']}: {entry['description']} "
                f"({', '.join(t['name'] for t in entry['tools'])})"
                for entry in caps["capabilities"]
            )
            + f"\n{CAPABILITY_BLOCK_END}\n"
        )

    messages = [ChatMessage("system", system)]
    messages.extend(ChatMessage(row["role"], row["content"]) for row in history)
    messages.append(ChatMessage("user", req.message))
    try:
        response = await complete(messages)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    reply = response.text.strip()
    reply = _human_reply(reply)
    if not reply:
        reply = capability_answer(
            [
                {"title": a["title"], "description": a["description"], "tools": []}
                for a in (await capabilities())["capabilities"]
            ],
            (await capabilities())["tool_count"],
        )

    remember_conversation(req.session_id, "user", req.message)
    remember_conversation(req.session_id, "assistant", reply)
    return {
        "reply": reply,
        "provider": response.provider,
        "model": response.model,
        "usage": response.usage,
        "memories_used": len(memories),
    }


@app.get("/api/conversation/openers")
async def conversation_openers() -> dict[str, Any]:
    """Human-sounding openers so the chat never starts with a blank screen."""
    return {
        "openers": [
            "Sab kuch theek hai? Kya kar rahe ho aaj?",
            "Koi file, folder ya project pe kaam karwana hai?",
            "System ka haal batao - CPU, RAM, disk.",
            "Kuch research karke report chahiye?",
        ],
        "suggestions": [
            "Mera system slow kyun lag raha hai?",
            "Is folder ke saare PDF files list karo",
            "Aaj ke top tech news batao",
            "Mera ek chhota sa portfolio website bana do",
        ],
    }


@app.get("/api/rooms")
async def rooms() -> dict[str, Any]:
    """The rooms KHAN AI is present in."""
    from .room import list_rooms

    return {"rooms": list_rooms()}


@app.get("/api/rooms/{room_id}/presence")
async def room_presence(room_id: str) -> dict[str, Any]:
    """Who is in the room right now (a real count, not a simulation)."""
    from .room import presence

    return presence(room_id)


class RoomPresenceRequest(BaseModel):
    session_key: str = ""
    name: str = ""


@app.post("/api/rooms/{room_id}/presence")
async def room_join(room_id: str, req: RoomPresenceRequest) -> dict[str, Any]:
    """Register a visitor as present in the room (heartbeat)."""
    from .room import presence, touch_presence

    if req.session_key:
        touch_presence(room_id, req.session_key)
    return presence(room_id)


@app.get("/api/rooms/{room_id}/messages")
async def room_messages(room_id: str, limit: int = 60) -> dict[str, Any]:
    from .room import list_messages

    return {"room": room_id, "messages": list_messages(room_id, limit)}


class RoomMessageRequest(BaseModel):
    room_id: str = "lobby"
    author: str = "guest"
    text: str = ""
    session_key: str = ""


@app.post("/api/rooms/{room_id}/messages")
async def post_room_message(room_id: str, req: RoomMessageRequest) -> dict[str, Any]:
    """Post a message in the room. KHAN AI answers it and speaks the reply."""
    from .room import add_message, touch_presence

    if req.session_key:
        touch_presence(room_id, req.session_key)
    try:
        message = add_message(room_id, req.author or "guest", req.text, "user")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    # KHAN AI replies in the room, in the same voice as the chat endpoint.
    reply_text = ""
    provider = "offline-fallback"
    model = "rules-v1"
    try:
        reply = await chat(ChatRequest(message=req.text, session_id=f"room:{room_id}"))
        reply_text = str(reply.get("reply", ""))
        provider = str(reply.get("provider", provider))
        model = str(reply.get("model", model))
    except Exception as exc:  # pragma: no cover - defensive
        reply_text = f"KHAN AI is busy right now ({exc})."

    agent_message = add_message(room_id, "KHAN AI", reply_text, "assistant")
    agent_message["provider"] = provider
    agent_message["model"] = model

    return {"message": message, "reply": agent_message}


@app.post("/api/task/plan")
async def task_plan(req: PlanRequest) -> dict[str, Any]:
    from .orchestrator import plan
    try:
        return {"ok": True, "plan": await plan(req.request)}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/task/run")
async def task_run(req: CommandRequest) -> dict[str, Any]:
    """Full autonomous execution of a natural-language request."""
    return await handle_request(req.command, session_id=req.session_id)


@app.post("/api/task/run/stream")
async def task_run_stream(req: CommandRequest) -> JSONResponse:
    """Start a task and return its id; progress arrives over the WebSocket."""
    task_id = __import__("uuid").uuid4().hex[:12]

    async def runner() -> None:
        try:
            await handle_request(req.command, session_id=req.session_id, task_id=task_id)
        except Exception as exc:  # pragma: no cover - defensive
            await bus.publish("task_failed", {"task_id": task_id, "error": str(exc)})

    asyncio.create_task(runner())
    return JSONResponse({"ok": True, "task_id": task_id})


@app.get("/api/tasks")
async def list_tasks(limit: int = 30) -> dict[str, Any]:
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM tasks ORDER BY created_at DESC LIMIT ?", (limit,)
    ).fetchall()
    return {"tasks": [dict(row) for row in rows]}


@app.get("/api/tasks/state")
async def task_state() -> dict[str, Any]:
    """Live task registry: what is running, what is active, what was stopped."""
    from .tasks import describe

    return {"ok": True, **describe()}


@app.get("/api/tasks/{task_id}")
async def get_task(task_id: str) -> dict[str, Any]:
    conn = get_connection()
    row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Task not found")
    task = dict(row)
    logs = conn.execute(
        "SELECT * FROM activity_log WHERE task_id = ? ORDER BY id ASC", (task_id,)
    ).fetchall()
    task["logs"] = [dict(l) for l in logs]
    return task


# --------------------------------------------------------------------------- memory


@app.get("/api/memory")
async def memory_list(category: str | None = None, limit: int = 200) -> dict[str, Any]:
    return {"memories": list_memories(category, limit)}


@app.post("/api/memory")
async def memory_create(req: MemoryRequest) -> dict[str, Any]:
    return {"memory": add_memory(req.content, req.category, req.keywords)}


@app.patch("/api/memory/{memory_id}")
async def memory_update(memory_id: int, req: MemoryUpdate) -> dict[str, Any]:
    updated = update_memory(memory_id, **req.model_dump(exclude_none=True))
    if not updated:
        raise HTTPException(status_code=404, detail="Memory not found")
    return {"memory": updated}


@app.delete("/api/memory/{memory_id}")
async def memory_delete(memory_id: int) -> dict[str, Any]:
    if not delete_memory(memory_id):
        raise HTTPException(status_code=404, detail="Memory not found")
    return {"ok": True}


@app.get("/api/memory/search")
async def memory_search(q: str, limit: int = 10) -> dict[str, Any]:
    return {"results": search_memories(q, limit)}


@app.delete("/api/memory")
async def memory_clear() -> dict[str, Any]:
    return {"deleted": clear_memories()}


@app.get("/api/sessions")
async def sessions() -> dict[str, Any]:
    return {"sessions": list_sessions()}


@app.get("/api/sessions/{session_id}")
async def session_messages(session_id: str) -> dict[str, Any]:
    return {"messages": get_conversation(session_id)}


# --------------------------------------------------------------------------- settings


def active_provider_info() -> dict[str, Any]:
    """Which brain will actually answer right now."""
    from .llm.offline import build_offline_provider

    settings = get_settings()
    name = str(settings.get("llm_provider") or "gemini")
    provider = build_provider(name)
    if provider.available():
        model = provider._model() if hasattr(provider, "_model") else settings.get(f"{name}_model")
        return {"provider": name, "model": model, "mode": "llm"}
    return {
        "provider": "offline-fallback",
        "model": "rules-v1",
        "mode": "offline",
        "note": "No AI provider is configured. KHAN AI is using its deterministic offline engine.",
    }


@app.get("/api/settings")
async def settings_get() -> dict[str, Any]:
    return {
        "settings": public_settings(),
        "providers": available_providers(),
        "active": active_provider_info(),
    }


@app.patch("/api/settings")
async def settings_patch(patch: SettingsPatch) -> dict[str, Any]:
    save_settings(patch.values)
    return {"settings": public_settings()}


# --------------------------------------------------------------------------- approvals & tools


@app.get("/api/approvals")
async def approvals(status: str | None = "pending") -> dict[str, Any]:
    return {"approvals": list_approvals(status)}


@app.post("/api/approvals/{approval_id}")
async def approval_resolve(approval_id: int, req: ApprovalRequest) -> dict[str, Any]:
    from .tools.registry import execute_now, tool_for_action

    resolved = resolve_approval(approval_id, req.approved)
    if not resolved:
        raise HTTPException(status_code=404, detail="Approval not found")
    result: dict[str, Any] | None = None
    if req.approved:
        arguments = dict(resolved.get("arguments") or {})
        tool_name = arguments.pop("_tool", None)
        tool = tool_for_action(resolved["action"]) if not tool_name else None
        if tool_name is None and tool is None:
            result = {"ok": False, "error": "No tool mapped to this action"}
        else:
            if tool is None:
                from .tools.registry import TOOLS_BY_NAME

                tool = TOOLS_BY_NAME.get(tool_name)
            result = await execute_now(tool.name, arguments)
    return {"approval": resolved, "result": result}


@app.post("/api/tools/invoke")
async def tool_invoke(req: ToolRequest) -> dict[str, Any]:
    return await invoke(req.name, req.arguments)


@app.get("/api/self-improvement")
async def self_improvement() -> dict[str, Any]:
    from .self_improve import analyze_failures, known_improvements

    return {"analysis": analyze_failures(), "improvements": known_improvements()}


@app.post("/api/self-improvement/analyze")
async def self_improvement_analyze() -> dict[str, Any]:
    from .self_improve import propose_improvements

    return propose_improvements()


@app.post("/api/self-improvement/{memory_id}/adopt")
async def self_improvement_adopt(memory_id: int) -> dict[str, Any]:
    from .self_improve import apply_improvement

    result = apply_improvement(memory_id)
    if not result.get("ok"):
        raise HTTPException(status_code=400, detail=result.get("error"))
    return result


@app.get("/api/activity")
async def activity(limit: int = 100) -> dict[str, Any]:
    conn = get_connection()
    rows = conn.execute(
        "SELECT * FROM activity_log ORDER BY id DESC LIMIT ?", (limit,)
    ).fetchall()
    return {"activity": [dict(r) for r in rows]}


# --------------------------------------------------------------------------- keys & providers


KEY_LABELS = {
    "nvidia_api_key": "NVIDIA NIM",
    "elevenlabs_api_key": "ElevenLabs",
    "gemini_api_key": "Google Gemini",
    "openai_api_key": "OpenAI",
    "custom_api_key": "Custom OpenAI-compatible",
}

KEY_HINTS = {
    "nvidia_api_key": "https://build.nvidia.com -> API Keys -> Generate",
    "elevenlabs_api_key": "https://elevenlabs.io -> Profile -> API Keys",
    "gemini_api_key": "https://aistudio.google.com/apikey",
    "openai_api_key": "https://platform.openai.com/api-keys",
    "custom_api_key": "Any OpenAI-compatible endpoint",
}


@app.get("/api/keys")
async def keys_get() -> dict[str, Any]:
    """Status of every credential KHAN AI can use (values never leave the backend)."""
    settings = get_settings()
    keys = []
    for name, label in KEY_LABELS.items():
        value = str(settings.get(name) or "")
        keys.append(
            {
                "name": name,
                "label": label,
                "configured": bool(value),
                "hint": KEY_HINTS.get(name, ""),
                "masked": (value[:4] + "..." + value[-4:]) if len(value) > 8 else ("*" * len(value) if value else ""),
                "source": "env" if os.environ.get(f"KHANAI_{name.upper()}") else "database",
            }
        )
    return {"keys": keys}


class KeyRequest(BaseModel):
    api_key: str = ""
    clear: bool = False


@app.post("/api/keys/{name}")
async def keys_set(name: str, req: KeyRequest) -> dict[str, Any]:
    """Store (or clear) an API key from the UI. Secrets stay server-side."""
    if name not in KEY_LABELS:
        raise HTTPException(status_code=400, detail=f"Unknown key '{name}'")
    if req.clear:
        save_settings({name: ""})
        return {"ok": True, "name": name, "configured": False}
    value = req.api_key.strip()
    if not value:
        raise HTTPException(status_code=400, detail="API key is empty")
    save_settings({name: value})
    get_settings(refresh=True)
    return {"ok": True, "name": name, "configured": True}


@app.get("/api/nvidia/models")
async def nvidia_models() -> dict[str, Any]:
    from .llm.providers import NvidiaProvider

    provider = NvidiaProvider()
    models = await provider.list_models()
    selected = str(get_settings().get("nvidia_model") or "")

    # If the stored model is no longer offered by NVIDIA (models get retired),
    # switch to a live one automatically instead of failing every task.
    live_ids = {m["id"] for m in models}
    if selected and live_ids and selected not in live_ids:
        preferred = _pick_nvidia_model(models)
        if preferred:
            save_settings({"nvidia_model": preferred})
            selected = preferred

    return {
        "models": models,
        "selected": selected,
        "source": "api" if provider.api_key else "catalogue",
    }


# Preferred NVIDIA models for the KHAN AI brain, best first. Only used to
# auto-correct a retired selection, never to override a live user choice.
NVIDIA_MODEL_PREFERENCE = [
    "nvidia/llama-3.1-nemotron-70b-instruct",
    "nvidia/nemotron-4-340b-instruct",
    "meta/llama-3.3-70b-instruct",
    "meta/llama-3.1-405b-instruct",
    "qwen/qwen2.5-coder-32b-instruct",
    "deepseek-ai/deepseek-r1",
    "meta/llama-3.1-70b-instruct",
]


def _pick_nvidia_model(models: list[dict[str, str]]) -> str:
    """Choose a sensible general-purpose model from the live NIM list."""
    live_ids = [m["id"] for m in models]
    for preferred in NVIDIA_MODEL_PREFERENCE:
        if preferred in live_ids:
            return preferred
    # Otherwise skip specialised models (safety guards, embeddings, rerankers)
    # and take the first general instruct model.
    skip = ("guard", "safety", "embed", "rerank", "vision", "nemoretriever")
    for model_id in live_ids:
        lowered = model_id.lower()
        if any(word in lowered for word in skip):
            continue
        if "instruct" in lowered or "chat" in lowered or lowered.endswith("-it"):
            return model_id
    return ""


@app.post("/api/nvidia/test")
async def nvidia_test() -> dict[str, Any]:
    from .llm.providers import NvidiaProvider

    return await NvidiaProvider().test_connection()


# --------------------------------------------------------------------------- voice


@app.get("/api/voice/status")
async def voice_status() -> dict[str, Any]:
    from .voice.engine import voice_status as status

    return status()


@app.post("/api/voice/speak")
async def voice_speak(payload: dict[str, Any]) -> dict[str, Any]:
    from .voice.engine import speak

    return await speak(str(payload.get("text", "")), bool(payload.get("enabled", True)))


@app.post("/api/voice/tts")
async def voice_tts(payload: dict[str, Any]) -> Any:
    """Return synthesized audio for the browser to play.

    Engine order: explicit `engine` in the payload, else the saved setting,
    else Google AI Studio when a key exists, else ElevenLabs, else the free
    Edge neural voices.
    """
    from fastapi.responses import Response

    from .voice import edge_tts, elevenlabs, gemini
    from .voice.engine import resolve_tts_engine

    text = str(payload.get("text", "")).strip()
    if not text:
        raise HTTPException(status_code=400, detail="Nothing to speak")
    engine = resolve_tts_engine(payload.get("engine"))
    if engine == "elevenlabs":
        result = await elevenlabs.synthesize(
            text, payload.get("voice_id"), payload.get("model")
        )
    elif engine == "gemini":
        result = await gemini.synthesize(
            text, payload.get("voice_id"), payload.get("model")
        )
    else:
        result = await edge_tts.synthesize(text, payload.get("voice_id"))
    if not result.get("ok"):
        raise HTTPException(status_code=503, detail=result.get("error"))
    return Response(
        content=result["audio"],
        media_type=result.get("content_type", "audio/mpeg"),
        headers={"X-Voice-Id": result.get("voice_id", ""), "X-Voice-Engine": engine},
    )


@app.post("/api/voice/stt")
async def voice_stt(
    audio: bytes = Body(...), content_type: str | None = None
) -> dict[str, Any]:
    """Transcribe uploaded audio.

    Uses Google AI Studio when its key is bound, otherwise ElevenLabs Scribe.
    """
    from .voice import elevenlabs, gemini
    from .voice.engine import resolve_stt_engine

    if not audio:
        raise HTTPException(status_code=400, detail="No audio received")
    engine = resolve_stt_engine()
    if engine == "gemini":
        result = await gemini.transcribe(audio, content_type or "audio/webm", None)
    else:
        result = await elevenlabs.transcribe(audio)
    if not result.get("ok"):
        raise HTTPException(status_code=503, detail=result.get("error"))
    return result


@app.get("/api/voice/gemini-voices")
async def voice_gemini_voices() -> dict[str, Any]:
    """Prebuilt Gemini TTS voices."""
    from .voice import gemini

    return await gemini.list_voices()


@app.get("/api/voice/voices")
async def voice_voices() -> dict[str, Any]:
    from .voice import elevenlabs

    return await elevenlabs.list_voices()


@app.post("/api/voice/listen")
async def voice_listen(payload: dict[str, Any] | None = None) -> dict[str, Any]:
    """Capture one utterance with the server microphone and transcribe it.

    Uses the native recogniser (speech_recognition) when it is installed;
    the browser Web Speech API remains the fallback.
    """
    from .voice.engine import alisten_once

    options = payload or {}
    timeout = int(options.get("timeout") or 8)
    language = str(options.get("language") or "en-US")
    result = await alisten_once(timeout=timeout, language=language)
    if not result.get("ok"):
        raise HTTPException(status_code=503, detail=result.get("error"))
    return result


@app.get("/api/voice/edge-voices")
async def voice_edge_voices(locale: str = "en") -> dict[str, Any]:
    """Free, key-less Microsoft Edge neural voices."""
    from .voice import edge_tts

    return await edge_tts.list_voices(locale)


@app.post("/api/voice/test")
async def voice_test(engine: str | None = None) -> dict[str, Any]:
    from .voice import edge_tts, elevenlabs, gemini
    from .voice.engine import resolve_tts_engine

    chosen = resolve_tts_engine(engine)
    if chosen == "elevenlabs":
        return await elevenlabs.test_connection()
    if chosen == "gemini":
        return await gemini.test_connection()
    return await edge_tts.test_connection()


# --------------------------------------------------------------------------- timers & control


@app.get("/api/timers")
async def list_timers(status: str | None = None) -> dict[str, Any]:
    """Timers and reminders known to this core."""
    from .timers import list_timers as _list

    timers = _list(status)
    return {"ok": True, "count": len(timers), "timers": timers}


class TimerRequest(BaseModel):
    label: str = "Reminder"
    seconds: int


@app.post("/api/timers")
async def create_timer(req: TimerRequest) -> dict[str, Any]:
    from .timers import add_timer

    if req.seconds <= 0:
        raise HTTPException(status_code=400, detail="seconds must be positive")
    return {"ok": True, **add_timer(req.label, req.seconds)}


@app.delete("/api/timers/{timer_id}")
async def delete_timer(timer_id: str) -> dict[str, Any]:
    from .timers import cancel_timer

    result = cancel_timer(timer_id)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error", "Timer not found"))
    return result


@app.post("/api/tasks/{task_id}/cancel")
async def cancel_task(task_id: str) -> dict[str, Any]:
    """Stop a running task. The operator's Stop button calls this."""
    from .tasks import cancel_task as _cancel

    was_running = await _cancel(task_id)
    conn = get_connection()
    conn.execute(
        "UPDATE tasks SET status = 'cancelled', completed_at = datetime('now') "
        "WHERE id = ? AND status = 'running'",
        (task_id,),
    )
    conn.commit()
    await bus.publish("task_cancelled", {"task_id": task_id, "summary": "Stopped by the operator"})
    return {"ok": True, "task_id": task_id, "was_running": was_running}


@app.post("/api/stop")
async def emergency_stop() -> dict[str, Any]:
    """Emergency stop: cancel every task that is active on this core.

    Work in flight unwinds at the next checkpoint. New tasks can still be
    started right after - the emergency stop halts the current work, it does
    not disable the assistant.
    """
    from .tasks import cancel_all

    ids = await cancel_all()
    conn = get_connection()
    for task_id in ids:
        conn.execute(
            "UPDATE tasks SET status = 'cancelled', completed_at = datetime('now') "
            "WHERE id = ? AND status = 'running'",
            (task_id,),
        )
    conn.commit()
    await bus.publish("task_cancelled", {"task_id": None, "summary": "Emergency stop pressed"})
    return {"ok": True, "stopped": ids, "count": len(ids)}


@app.post("/api/tasks/resume")
async def resume_tasks() -> dict[str, Any]:
    """Clear every stop flag so new work can be scheduled again."""
    from .tasks import resume_all

    ids = await resume_all()
    return {"ok": True, "cleared": ids, "count": len(ids)}


# --------------------------------------------------------------------------- websocket


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        for event in bus.history()[-50:]:
            await websocket.send_json(event)
        async for event in bus.subscribe():
            await websocket.send_json(event)
    except WebSocketDisconnect:
        pass
    except Exception:
        try:
            await websocket.close()
        except Exception:
            pass


@app.get("/api/events")
async def events_sse() -> Any:
    """Server-sent events stream of live agent activity."""
    from fastapi.responses import StreamingResponse

    async def generator():
        # Flush headers immediately so the browser EventSource connects.
        yield ": khanai stream open\n\n"
        for event in bus.history()[-30:]:
            yield f"data: {json.dumps(event)}\n\n"
        async for event in bus.subscribe():
            yield f"data: {json.dumps(event)}\n\n"

    return StreamingResponse(
        generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# --------------------------------------------------------------------------- static frontend (optional)

FRONTEND_DIST = Path(os.environ.get("KHANAI_FRONTEND", DATA_DIR.parent / "frontend" / "dist"))


class SPAStaticFiles(StaticFiles):
    """Static files with SPA fallback: unknown routes return index.html."""

    async def get_response(self, path: str, scope: Any) -> Any:
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            if exc.status_code != 404:
                raise
            try:
                return await super().get_response("index.html", scope)
            except StarletteHTTPException:
                raise exc


if FRONTEND_DIST.exists():
    app.mount("/app", SPAStaticFiles(directory=str(FRONTEND_DIST), html=True), name="frontend")


@app.get("/")
async def root() -> Any:
    return {
        "app": "KHAN AI",
        "tagline": "Think. Execute. Create. Control.",
        "docs": "/docs",
        "frontend": "/app" if FRONTEND_DIST.exists() else "Run the Next.js dev server on port 4000",
    }
