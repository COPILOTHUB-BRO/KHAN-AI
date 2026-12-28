"""Unified tool registry.

Each tool declares a JSON-schema-ish parameter spec and a risk action, so the
orchestrator can call it, the permission layer can gate it and the UI can show
what is about to happen.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

from ..permissions import classify, requires_approval
from . import browser, clipboard, desktop, documents, filesystem, shell, system

ToolFn = Callable[..., Awaitable[Any]]


@dataclass
class Tool:
    name: str
    description: str
    params: dict[str, str]
    action: str
    fn: ToolFn
    agent: str = "general"
    requires_platform: str | None = None  # e.g. "windows"

    def spec(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "parameters": self.params,
            "action": self.action,
            "agent": self.agent,
        }


def _spec(params: dict[str, str]) -> dict[str, str]:
    return params


async def read_document(path: str) -> dict[str, Any]:
    """Read any supported document type, choosing the right reader."""
    target = str(path).lower()
    if target.endswith(".pdf"):
        return await documents.read_pdf(path)
    if target.endswith(".docx"):
        return await documents.read_docx(path)
    if target.endswith(".xlsx") or target.endswith(".xlsm"):
        return await documents.read_xlsx(path)
    if target.endswith(".json"):
        return await documents.summarize_json(path)
    return await filesystem.read_file(path)


async def store_memory(content: str, category: str = "general", keywords: str = "") -> dict[str, Any]:
    from ..memory import add_memory

    if not content.strip():
        return {"ok": False, "error": "Nothing to remember"}
    memory = add_memory(content, category, keywords, source="agent")
    return {"ok": True, "memory_id": memory["id"], "content": memory["content"], "category": memory["category"]}


async def recall_memories(query: str, limit: int = 5) -> dict[str, Any]:
    from ..memory import search_memories

    results = search_memories(query, limit)
    return {
        "ok": True,
        "count": len(results),
        "results": [
            {"id": r["id"], "content": r["content"], "category": r["category"], "score": r.get("score")}
            for r in results
        ],
    }


async def set_timer(label: str, seconds: int) -> dict[str, Any]:
    """Create a timer / reminder that fires after a number of seconds."""
    from ..timers import add_timer

    try:
        total = int(seconds)
    except (TypeError, ValueError):
        return {"ok": False, "error": f"'{seconds}' is not a number of seconds"}
    if total <= 0:
        return {"ok": False, "error": "The timer length must be a positive number of seconds"}
    timer = add_timer(str(label or "Reminder"), total)
    return {"ok": True, **timer}


async def list_timers(status: str | None = None) -> dict[str, Any]:
    from ..timers import list_timers as _list

    timers = _list(status)
    return {"ok": True, "count": len(timers), "timers": timers}


async def cancel_timer(timer_id: str) -> dict[str, Any]:
    from ..timers import cancel_timer as _cancel

    return _cancel(str(timer_id))


TOOLS: list[Tool] = [
    Tool(
        name="read_file",
        description="Read a text file from disk and return its contents.",
        params=_spec({"path": "absolute path of the file"}),
        action="read_file",
        fn=filesystem.read_file,
        agent="file",
    ),
    Tool(
        name="write_file",
        description="Write text content to a file, creating parent folders as needed.",
        params=_spec({"path": "path to write to", "content": "text content", "append": "true/false"}),
        action="write_file",
        fn=filesystem.write_file,
        agent="file",
    ),
    Tool(
        name="create_folder",
        description="Create a directory (and parents).",
        params=_spec({"path": "directory path"}),
        action="create_folder",
        fn=filesystem.create_folder,
        agent="file",
    ),
    Tool(
        name="list_directory",
        description="List files and folders in a directory.",
        params=_spec({"path": "directory path"}),
        action="list_directory",
        fn=filesystem.list_directory,
        agent="file",
    ),
    Tool(
        name="search_files",
        description="Search the filesystem for files matching a name fragment.",
        params=_spec({"pattern": "name fragment", "root": "optional root directory"}),
        action="search_files",
        fn=filesystem.search_files,
        agent="file",
    ),
    Tool(
        name="move_path",
        description="Move or rename a file/folder.",
        params=_spec({"source": "path", "destination": "path"}),
        action="move_path",
        fn=filesystem.move_path,
        agent="file",
    ),
    Tool(
        name="delete_path",
        description="Delete a file or folder. Requires explicit approval.",
        params=_spec({"path": "path", "recursive": "true/false"}),
        action="delete_path",
        fn=filesystem.delete_path,
        agent="file",
    ),
    Tool(
        name="run_command",
        description="Run a shell / PowerShell command and return stdout and stderr.",
        params=_spec({"command": "command string", "cwd": "optional working directory"}),
        action="run_command",
        fn=shell.run_command,
        agent="pc",
    ),
    Tool(
        name="open_application",
        description="Launch a desktop application (Chrome, Edge, VS Code, Notepad...).",
        params=_spec({"name": "application name", "args": "optional list of arguments"}),
        action="open_application",
        fn=shell.open_application,
        agent="pc",
    ),
    Tool(
        name="close_application",
        description="Close a running application.",
        params=_spec({"name": "process/application name"}),
        action="close_application",
        fn=shell.close_application,
        agent="pc",
    ),
    Tool(
        name="system_status",
        description="Get CPU, RAM, disk and process usage for this machine.",
        params=_spec({}),
        action="system_status",
        fn=system.system_snapshot,
        agent="monitor",
    ),
    Tool(
        name="web_search",
        description="Search the internet and return result links and page text.",
        params=_spec({"query": "search terms", "engine": "duckduckgo|google|bing"}),
        action="web_search",
        fn=browser.search_web,
        agent="research",
    ),
    Tool(
        name="read_webpage",
        description="Open a URL and return its visible text content.",
        params=_spec({"url": "full URL"}),
        action="read_webpage",
        fn=browser.read_page,
        agent="research",
    ),
    Tool(
        name="fill_form",
        description="Fill a web form. Submitting requires approval for external effects.",
        params=_spec({"url": "URL", "fields": "selector -> value map", "submit": "true/false"}),
        action="form_submit",
        fn=browser.fill_form,
        agent="research",
    ),
    Tool(
        name="screenshot",
        description="Capture the current screen and save it to a PNG file.",
        params=_spec({"path": "optional output path", "region": "optional [x,y,w,h]"}),
        action="take_screenshot",
        fn=desktop.screenshot,
        agent="pc",
    ),
    Tool(
        name="read_screen",
        description="Read visible text from the screen using OCR or UI Automation.",
        params=_spec({"path": "optional screenshot path"}),
        action="read_screen",
        fn=desktop.screen_text,
        agent="pc",
    ),
    Tool(
        name="click",
        description="Click the mouse at the given screen coordinates.",
        params=_spec({"x": "x coordinate", "y": "y coordinate", "button": "left|right|middle"}),
        action="mouse_click",
        fn=desktop.click,
        agent="pc",
    ),
    Tool(
        name="type_text",
        description="Type text into the focused window.",
        params=_spec({"text": "text to type"}),
        action="keyboard_type",
        fn=desktop.type_text,
        agent="pc",
    ),
    Tool(
        name="press_key",
        description="Press a keyboard key such as enter, tab or ctrl.",
        params=_spec({"key": "key name", "presses": "number of presses"}),
        action="keyboard_press",
        fn=desktop.press_key,
        agent="pc",
    ),
    Tool(
        name="list_windows",
        description="List visible desktop windows and their titles.",
        params=_spec({}),
        action="list_windows",
        fn=desktop.list_windows,
        agent="pc",
    ),
    Tool(
        name="focus_window",
        description="Bring a window to the foreground by title.",
        params=_spec({"title": "window title fragment"}),
        action="focus_window",
        fn=desktop.focus_window,
        agent="pc",
    ),
    Tool(
        name="read_document",
        description="Read a document (PDF, Word, Excel, CSV, TXT) and return its content.",
        params=_spec({"path": "file path"}),
        action="read_file",
        fn=read_document,
        agent="file",
    ),
    Tool(
        name="store_memory",
        description="Store a durable fact about the user (preference, project, decision).",
        params=_spec({"content": "the fact to remember", "category": "preference|project|decision|general"}),
        action="store_memory",
        fn=store_memory,
        agent="memory",
    ),
    Tool(
        name="recall_memories",
        description="Search long-term memory for relevant facts.",
        params=_spec({"query": "what to look for", "limit": "max results"}),
        action="recall_memories",
        fn=recall_memories,
        agent="memory",
    ),
    Tool(
        name="write_spreadsheet",
        description="Write rows into a new Excel (.xlsx) spreadsheet.",
        params=_spec({"path": "output path", "rows": "list of rows", "sheet": "sheet name"}),
        action="write_file",
        fn=documents.write_xlsx,
        agent="file",
    ),
    Tool(
        name="set_timer",
        description="Set a timer or reminder that fires after a number of seconds.",
        params=_spec({"label": "what the reminder is about", "seconds": "number of seconds"}),
        action="set_timer",
        fn=set_timer,
        agent="utility",
    ),
    Tool(
        name="list_timers",
        description="List the timers and reminders that are pending or already fired.",
        params=_spec({"status": "optional: pending|fired|cancelled"}),
        action="list_timers",
        fn=list_timers,
        agent="utility",
    ),
    Tool(
        name="cancel_timer",
        description="Cancel a pending timer or reminder by its id.",
        params=_spec({"timer_id": "id of the timer"}),
        action="cancel_timer",
        fn=cancel_timer,
        agent="utility",
    ),
    Tool(
        name="clipboard_read",
        description="Read the text currently on the system clipboard.",
        params=_spec({}),
        action="clipboard_read",
        fn=clipboard.read_clipboard,
        agent="utility",
    ),
    Tool(
        name="clipboard_write",
        description="Put text on the system clipboard.",
        params=_spec({"text": "text to copy"}),
        action="clipboard_write",
        fn=clipboard.write_clipboard,
        agent="utility",
    ),
]

TOOLS_BY_NAME: dict[str, Tool] = {tool.name: tool for tool in TOOLS}


def tool_specs(agent: str | None = None) -> list[dict[str, Any]]:
    if agent:
        return [t.spec() for t in TOOLS if t.agent == agent]
    return [t.spec() for t in TOOLS]


async def execute_now(name: str, arguments: dict[str, Any] | None = None) -> dict[str, Any]:
    """Execute a tool immediately, bypassing the approval gate.

    Only call this after the user has explicitly approved the action.
    """
    arguments = arguments or {}
    tool = TOOLS_BY_NAME.get(name)
    if tool is None:
        return {"ok": False, "error": f"Unknown tool: {name}"}
    try:
        outcome = tool.fn(**arguments)
        result = await outcome if asyncio.iscoroutine(outcome) else outcome
    except TypeError as exc:
        return {"ok": False, "error": f"Bad arguments for {name}: {exc}"}
    except Exception as exc:
        return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}
    if isinstance(result, dict):
        result.setdefault("ok", True)
        result["risk"] = classify(tool.action, arguments).risk
    return result


def tool_for_action(action: str) -> Tool | None:
    for tool in TOOLS:
        if tool.action == action:
            return tool
    return None


async def invoke(name: str, arguments: dict[str, Any] | None = None) -> dict[str, Any]:
    """Run a tool, enforcing the permission model."""
    arguments = arguments or {}
    tool = TOOLS_BY_NAME.get(name)
    if tool is None:
        return {"ok": False, "error": f"Unknown tool: {name}"}

    decision = classify(tool.action, arguments)
    if requires_approval(tool.action, arguments):
        from ..permissions import request_approval, approved_matching

        existing = approved_matching(tool.action, arguments)
        if existing is None:
            payload = {**arguments, "_tool": name}
            approval = request_approval(None, tool.action, payload, decision.risk)
            return {
                "ok": False,
                "needs_approval": True,
                "approval": approval,
                "error": f"Action '{tool.action}' requires user approval",
            }

    try:
        outcome = tool.fn(**arguments)
        result = await outcome if asyncio.iscoroutine(outcome) else outcome
    except TypeError as exc:
        return {"ok": False, "error": f"Bad arguments for {name}: {exc}"}
    except Exception as exc:
        return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}

    if isinstance(result, dict):
        result.setdefault("ok", True)
        result["risk"] = decision.risk
    return result
