"""Offline fallback provider.

This is NOT a language model. It is a deterministic, rule-based engine that
lets KHAN AI keep working (plan -> execute tools -> report) when no AI
provider is configured. It is always surfaced in the UI as
"offline-fallback" so the user is never misled about what produced a result.
"""

from __future__ import annotations

import json
import re
from typing import Any

from .providers import ChatMessage, LLMResponse, ProviderError

PLANNER_MARKER = "PLANNER"
QA_MARKER = "QUALITY ASSURANCE"
# The conversational persona prompt. When this marker is present the caller
# wants a human sentence back, not the agent protocol JSON.
CHAT_MARKER = "You are KHAN AI - a personal AI colleague"

INTENTS: list[dict[str, Any]] = [
    {
        "id": "system_status",
        "keywords": ["cpu", "ram", "memory", "disk", "system status", "system health", "performance", "resources", "battery"],
        "agent": "monitor",
        "instruction": "Collect the current CPU, RAM and disk usage and report the machine health.",
        "goal": "CPU, RAM and disk values are returned",
    },
    {
        "id": "research",
        "keywords": ["research", "search the web", "find out about", "look up", "compare", "news about", "who is", "latest on"],
        "agent": "research",
        "instruction": "Search the internet for the topic, read the most relevant pages and summarise the findings with sources.",
        "goal": "search results and a written summary exist",
    },
    {
        "id": "build_project",
        "keywords": ["build", "create a website", "make an app", "develop", "scaffold", "generate code", "write a program"],
        "agent": "coding",
        "instruction": "Create the project folder and source files, install or resolve dependencies, run it and fix any errors.",
        "goal": "the project runs and its entry file exists",
    },
    {
        "id": "documents",
        "keywords": ["pdf", "word document", "docx", "excel", "xlsx", "spreadsheet", "csv"],
        "agent": "file",
        "instruction": "Open the target document, extract the required content and write the requested output file.",
        "goal": "the output document exists with the requested content",
    },
    {
        "id": "files",
        "keywords": ["folder", "file", "rename", "delete", "copy", "organize", "create a directory", "empty"],
        "agent": "file",
        "instruction": "Perform the requested file operation and report the exact resulting paths.",
        "goal": "the file or folder operation completed and the path is confirmed",
    },
    {
        "id": "apps",
        "keywords": ["open ", "launch", "notepad", "chrome", "edge", "vscode", "calculator", "notepad"],
        "agent": "pc",
        "instruction": "Launch the requested application on the desktop and confirm it started.",
        "goal": "the application process is running",
    },
    {
        "id": "commands",
        "keywords": ["run command", "powershell", "terminal", "execute", "shell"],
        "agent": "pc",
        "instruction": "Run the requested shell command and report its output.",
        "goal": "the command output is captured",
    },
    {
        "id": "communication",
        "keywords": ["email", "mail", "draft", "message", "letter", "reply to"],
        "agent": "comms",
        "instruction": "Draft the professional message and save it as a file for review.",
        "goal": "a draft file with the message exists",
    },
    {
        "id": "remember",
        "keywords": ["remember", "note that", "keep in mind", "my preference"],
        "agent": "memory",
        "instruction": "Store the stated preference in long-term memory and confirm it was saved.",
        "goal": "the memory entry is stored",
    },
]

TOOL_INTENTS: list[dict[str, Any]] = [
    {
        "id": "system_status",
        "keywords": ["cpu", "ram", "memory", "disk", "system status", "system health", "performance", "resource"],
        "tool": "system_status",
        "args": {},
    },
    {
        "id": "web_search",
        "keywords": ["search", "research", "look up", "find out", "latest", "news", "compare"],
        "tool": "web_search",
        "args": {},
    },
    {
        "id": "create_folder",
        "keywords": ["create a folder", "make a folder", "create a directory", "mkdir"],
        "tool": "create_folder",
        "args": {},
    },
    {
        "id": "write_file",
        "keywords": ["write", "create a file", "save", "make a file"],
        "tool": "write_file",
        "args": {},
    },
    {
        "id": "search_files",
        "keywords": ["find", "search for", "locate", "where is"],
        "tool": "search_files",
        "args": {},
    },
    {
        "id": "list_directory",
        "keywords": ["list", "show me the files", "what is in"],
        "tool": "list_directory",
        "args": {},
    },
    {
        "id": "read_file",
        "keywords": ["read", "open the file", "contents of"],
        "tool": "read_file",
        "args": {},
    },
    {
        "id": "run_command",
        "keywords": ["run command", "powershell", "terminal", "shell"],
        "tool": "run_command",
        "args": {},
    },
]


def _matches(text: str, keywords: list[str]) -> bool:
    lowered = text.lower()
    return any(keyword in lowered for keyword in keywords)


def _extract_quoted(text: str) -> str | None:
    match = re.search(r"['\"`]([^'\"`]{2,200})['\"`]", text)
    return match.group(1) if match else None


def _extract_path(text: str) -> str | None:
    match = re.search(r"([A-Za-z]:\\[^\s'\"]+|/(?:[\w.\-]+/)*[\w.\-]+)", text)
    return match.group(1).rstrip(".,") if match else None


# --------------------------------------------------------------- chat helpers

_GREETINGS = (
    "hi",
    "hey",
    "hello",
    "namaste",
    "namaskar",
    "good morning",
    "good evening",
    "good afternoon",
    "kaise ho",
    "kya haal",
    "how are you",
)

_THANKS = ("thank", "shukriya", "thanks", "dhanyavad", "thx")

_WHO = ("who are you", "tum kaun", "tu kaun", "aap kaun", "your name", "introduce")

_HINGLISH = (
    "kya",
    "kaise",
    "aap",
    "tum",
    "hai",
    "hain",
    "nahi",
    "kar",
    "karna",
    "batao",
    "bataiye",
    "mujhe",
    "mera",
    "meri",
    "kuch",
    "chalo",
    "haan",
    "namaste",
    "namaskar",
    "shukriya",
    "karte",
    "karna",
    "sakte",
    "chahiye",
    "karo",
)


def _looks_hinglish(lowered: str) -> bool:
    words = re.findall(r"[a-z]+", lowered)
    hits = sum(1 for word in words if word in _HINGLISH)
    return hits >= 2


def _is_hindi(text: str, lowered: str) -> bool:
    """True when the user wrote in Devanagari or in romanised Hindi."""
    if re.search(r"[\u0900-\u097F]", text):
        return True
    words = re.findall(r"[a-z]+", lowered)
    if any(word in _HINGLISH for word in words):
        return True
    return _looks_hinglish(lowered)


def _is_greeting(lowered: str) -> bool:
    stripped = lowered.strip(" .!?,")
    if not stripped:
        return False
    if len(stripped.split()) > 4:
        return False
    return any(stripped == word or stripped.startswith(word + " ") for word in _GREETINGS)


def _is_thanks(lowered: str) -> bool:
    return any(word in lowered for word in _THANKS)


def _is_who_are_you(lowered: str) -> bool:
    return any(word in lowered for word in _WHO)


def _parse_capability_block(
    system: str,
    start_marker: str = "<khan_capabilities>",
    end_marker: str = "</khan_capabilities>",
) -> list[dict[str, Any]]:
    """Recover the live capability list that the server injected into the prompt."""
    start = system.find(start_marker)
    end = system.find(end_marker)
    if start == -1 or end == -1 or end < start:
        return []
    block = system[start + len(start_marker) : end]

    caps: list[dict[str, Any]] = []
    for line in block.splitlines():
        line = line.strip()
        if not line.startswith("- ") or ":" not in line:
            continue
        title, _, rest = line[2:].partition(":")
        description = rest
        tools: list[str] = []
        if rest.endswith(")") and "(" in rest:
            description, _, tail = rest.partition("(")
            tools = [t.strip() for t in tail.rstrip(")").split(",") if t.strip()]
        caps.append(
            {
                "title": title.strip(),
                "description": description.strip(),
                "tools": [{"name": name} for name in tools],
            }
        )
    return caps


def _parse_tool_count(system: str) -> int:
    """Count the tools listed in the injected capability block."""
    return sum(len(cap["tools"]) for cap in _parse_capability_block(system))


class OfflineProvider:
    """Deterministic rule engine used when no AI provider is configured."""

    name = "offline-fallback"

    def available(self) -> bool:
        return True

    async def complete(self, messages: list[ChatMessage], **kwargs: Any) -> LLMResponse:
        system = messages[0].content if messages else ""
        user = messages[-1].content if messages else ""
        body = "\n".join(m.content for m in messages[1:])

        if PLANNER_MARKER in system:
            payload = self._plan(user)
        elif QA_MARKER in system:
            payload = {"final": self._verify(body)}
        elif CHAT_MARKER in system:
            # Conversational turn: the caller wants a human sentence.
            return LLMResponse(
                text=self._chat(system, user, body),
                provider=self.name,
                model="rules-v1",
                raw={"offline": True, "mode": "conversation"},
            )
        else:
            payload = self._agent_step(system, user, body)
        return LLMResponse(
            text=json.dumps(payload),
            provider=self.name,
            model="rules-v1",
            raw={"offline": True},
        )

    # ------------------------------------------------------------ conversation

    def _chat(self, system: str, user: str, body: str) -> str:
        """A human-sounding reply for the conversational endpoint.

        This is not a language model. It mirrors the user's language, answers
        greetings and capability questions honestly and never pretends that a
        provider is configured when none is.
        """
        from ..persona import (
            CAPABILITY_QUESTION_HINTS,
            CAPABILITY_BLOCK_END,
            CAPABILITY_BLOCK_START,
            capability_answer,
        )

        text = user.strip()
        lowered = text.lower()
        hindi = _is_hindi(text, lowered)

        if _is_who_are_you(lowered):
            reply = (
                "Main KHAN AI hoon - aap ka personal AI colleague. Main sirf baat nahi karta, "
                "files par kaam karta hoon, commands chalata hoon, web par research karta hoon, "
                "system check karta hoon aur aapki preferences yaad rakhta hoon."
                if hindi
                else "I'm KHAN AI - your personal AI colleague. I don't just chat: I work on your "
                "files, run commands, research on the web, check the system and remember your "
                "preferences."
            )
        elif any(hint in lowered for hint in CAPABILITY_QUESTION_HINTS):
            caps = _parse_capability_block(system, CAPABILITY_BLOCK_START, CAPABILITY_BLOCK_END)
            if caps:
                reply = capability_answer(caps, sum(len(c["tools"]) for c in caps))
            else:
                reply = (
                    "Main KHAN AI hoon - files par kaam, commands, research, system check aur "
                    "memories. Poori list is core se aati hai, abhi woh load nahi hui."
                    if hindi
                    else "I'm KHAN AI - files, commands, research, system checks and memory. "
                    "The full tool list lives on the core and has not loaded yet."
                )
        elif _is_greeting(lowered):
            reply = (
                "Namaste! Main theek hoon, aap bataiye aaj kya karna hai."
                if hindi
                else "Hey, good to see you. I'm doing fine - what are we working on today?"
            )
        elif _is_thanks(lowered):
            reply = (
                "Koi baat nahi - jab zaroorat ho, main yahin hoon."
                if hindi
                else "Anytime. Just call me when you need something."
            )
        else:
            reply = (
                "Main samajh gaya. Abhi koi AI provider configure nahi hai, isliye main har "
                "request ko apne khud ke deterministic rules se chalata hoon - Uplink tab mein "
                "provider key daal dijiye, uske baad main poori tarah natural language mein baat "
                "kar paunga.\n\nAapko abhi kya karwana hai?"
                if hindi
                else "Got it. No AI provider is configured on this core right now, so I am "
                "handling requests with my own deterministic rules. Add a provider key in "
                "Uplink and I will talk fully naturally.\n\nWhat would you like me to do?"
            )

        return reply

    # ---------------------------------------------------------------- planning

    def _plan(self, request: str) -> dict[str, Any]:
        steps: list[dict[str, Any]] = []
        for intent in INTENTS:
            if _matches(request, intent["keywords"]):
                steps.append(
                    {
                        "agent": intent["agent"],
                        "instruction": intent["instruction"],
                        "goal": intent["goal"],
                    }
                )
                break
        if not steps:
            steps.append(
                {
                    "agent": "orchestrator",
                    "instruction": request.strip(),
                    "goal": "the request is completed and reported honestly",
                }
            )
        steps.append(
            {
                "agent": "qa",
                "instruction": "Verify the executed steps and report clearly what is done and what is not.",
                "goal": "the verification states whether the request was fulfilled",
            }
        )
        return {
            "understanding": request.strip(),
            "complexity": "simple" if len(steps) <= 2 else "medium",
            "steps": steps,
        }

    # ---------------------------------------------------------------- agent step

    def _agent_step(self, system: str, user: str, body: str) -> dict[str, Any]:
        # A tool already ran: summarise its result instead of repeating it.
        if "Tool result:" in body:
            return {"thought": "Summarising the tool result", "final": self._summarize(body)}
        for intent in TOOL_INTENTS:
            if not _matches(user, intent["keywords"]):
                continue
            args = self._build_args(intent["tool"], user)
            return {"thought": f"Using {intent['tool']}", "tool": intent["tool"], "args": args}
        return {
            "thought": "No tool is required for this request",
            "final": (
                "Offline fallback mode is active (no AI provider is configured), so I executed "
                f"the deterministic plan for your request: {user.strip()}\n\n"
                "Add an API key in Settings to enable full natural-language planning."
            ),
        }

    def _build_args(self, tool: str, request: str) -> dict[str, Any]:
        path = _extract_path(request)
        text = _extract_quoted(request)
        if tool == "write_file":
            return {
                "path": path or "khanai_output.txt",
                "content": text or request.strip(),
            }
        if tool == "create_folder":
            return {"path": path or "khanai_output"}
        if tool == "read_file":
            return {"path": path or ""}
        if tool == "list_directory":
            return {"path": path or "."}
        if tool == "search_files":
            return {"pattern": text or request.strip()[:40], "root": path}
        if tool == "web_search":
            return {"query": text or request.strip(), "engine": "duckduckgo"}
        if tool == "run_command":
            return {"command": text or request.strip()}
        return {}

    # ---------------------------------------------------------------- verification

    def _summarize(self, body: str) -> str:
        results: list[dict[str, Any]] = []
        for chunk in body.split("Tool result:")[1:]:
            text = chunk.strip()
            end = text.find("\n")
            if end == -1:
                end = len(text)
            snippet = text[:end]
            try:
                results.append(json.loads(snippet))
            except json.JSONDecodeError:
                try:
                    start = snippet.find("{")
                    results.append(json.loads(snippet[start : snippet.rfind("}") + 1]))
                except (json.JSONDecodeError, ValueError):
                    results.append({"raw": snippet[:300]})
        if not results:
            return "The step completed (offline fallback mode)."
        last = results[-1]
        if isinstance(last, dict) and last.get("ok") is False:
            return f"The step did not complete: {last.get('error', 'unknown error')}"
        if isinstance(last, dict):
            keep = {
                key: last[key]
                for key in (
                    "path",
                    "cpu_percent",
                    "ram_percent",
                    "disk_percent",
                    "results",
                    "count",
                    "url",
                    "title",
                    "query",
                    "stdout",
                )
                if key in last
            }
            detail = json.dumps(keep, indent=2) if keep else json.dumps(last)[:600]
            return (
                "Completed using the offline fallback engine (no AI provider configured). "
                f"Result:\n{detail}"
            )
        return "Completed using the offline fallback engine."

    def _verify(self, body: str) -> str:
        failed = body.count("FAILED")
        if failed:
            return (
                f"Verification incomplete: {failed} step(s) reported FAILED. "
                "The claimed results could not be fully confirmed."
            )
        return (
            "Verification complete: the executed steps reported success. "
            "Offline fallback mode was used (no AI provider configured)."
        )


def build_offline_provider() -> OfflineProvider:
    return OfflineProvider()


def ensure_offline_fallback(providers: list[Any]) -> list[Any]:
    if not any(p.name == "offline-fallback" for p in providers):
        providers.append(build_offline_provider())
    return providers
