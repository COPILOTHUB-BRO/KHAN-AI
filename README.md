# KHAN AI

**Knowledge-based Human Assistance Network**
*Think. Execute. Create. Control.*

KHAN AI is an autonomous personal AI agent for Windows. It understands plain-language
instructions, plans the work, drives real tools on your machine, verifies the results
and shows you exactly what it did.

---

## What KHAN AI actually does

| Area | What is implemented |
|---|---|
| **Autonomous tasks** | Natural request → LLM plan → specialist agents execute → QA agent verifies → honest report |
| **Desktop control** | Launch/close apps, run PowerShell or shell commands, manage files, list/search/delete with confirmation |
| **Web research** | Real search + page extraction (Playwright), multi-step research reports |
| **Coding agent** | Creates project folders and files, runs the project, reads errors, fixes them |
| **File agent** | Read, write, create, move, search, convert; every write is logged |
| **Memory** | SQLite long-term memory with vector-style semantic search; inspect / edit / delete from the UI |
| **Voice** | ElevenLabs TTS + Scribe STT (record → transcribe → synthesise), with a browser speech fallback |
| **Monitoring** | Live CPU / RAM / disk / process panel on the dashboard |
| **Self-improvement** | Reviews its own failed runs, detects recurring error patterns, proposes workflow fixes; refuses to touch permissions/secrets |
| **Offline fallback** | Works with zero configuration using a deterministic rule engine (always labelled `offline-fallback`, never disguised as an LLM) |
| **Security** | LOW / MEDIUM / HIGH risk classification, approval queue, emergency Stop, full activity log |

Nothing is faked: every panel is fed by real data and every button calls a real backend.

---

## 1. Install (Windows 10 / 11)

Double-click **`install.bat`**. It will:

1. Check that Python 3.11+ is installed.
2. Create a private virtual environment in `.venv`.
3. Install all Python packages from `requirements.txt`.
4. Download the Chromium engine used by the research agent.
5. Create `.env` from `.env.example`.

> No programming knowledge needed. If `install.bat` says Python was not found, install
> Python from <https://www.python.org/downloads/> and tick **"Add Python to PATH"**.

## 2. Add your AI key

KHAN AI ships with **NVIDIA NIM as the default brain**. Open the app and go to the
**Credential Uplink** tab (the key icon in the top bar, or the `credentials` tab) and
paste your key straight into the panel. It is stored on this machine only.

| Provider | What you need | Where to get it |
|---|---|---|
| **NVIDIA NIM** (default) | NVIDIA API key | <https://build.nvidia.com> → API Keys → Generate |
| ElevenLabs (voice) | ElevenLabs API key | <https://elevenlabs.io> → Profile → API Keys |
| Google Gemini | Gemini API key | <https://aistudio.google.com/apikey> |
| OpenAI | OpenAI API key | <https://platform.openai.com/api-keys> |
| Ollama (fully local, free) | Install Ollama, then `ollama pull llama3.1` — no key needed | <https://ollama.com> |
| Custom OpenAI-compatible | Base URL + key (LM Studio, vLLM, Groq, Together…) | — |

The **Credential Uplink** panel gives you, for every key:

* a paste field with show/hide,
* a **Test** button that performs a real API call (NVIDIA completes a prompt, ElevenLabs
  lists your voices),
* a **Clear** button to remove the key,
* a masked status line showing whether the key is loaded and where it came from.

You can also pick the **NVIDIA model** (the live NIM catalogue is fetched from
`/api/nvidia/models`) and the **ElevenLabs voice** from the same panel.

### Which NVIDIA model should I use?

Not every model in the NIM catalogue is enabled on your account — NVIDIA returns
`404` or *"Function not found for account"* for the ones that are not. These are the
models verified to work with a standard API key:

| Model | Speed | Good for |
|---|---|---|
| `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | ~2s | **Default brain.** Fast, reliable JSON for the agent protocol |
| `nvidia/nemotron-3.5-lightning-30b-a3b` | ~1–3s | Reasoning-first answers |
| `qwen/qwen4-35b-a3b` | ~6s | High-quality multi-step plans |
| `thinkingmachines/inkling-2-mini` | fast | Short, snappy replies |
| `thinkingmachines/inkling-2-small` | 30–90s | Quality over speed |

Guard, safety, embedding, rerank and vision models are skipped automatically when
KHAN AI picks a model for itself, so you never end up on one by accident.

NVIDIA retires models from time to time (for example `meta/llama-3.3-70b-instruct`
was retired). When the selected model starts failing, KHAN AI notices the error and
automatically switches to the default brain above — no manual fix required.

If a model you picked stops working, open **Credential Uplink → NVIDIA → Test** and
pick another entry from the dropdown; the list is fetched live from NVIDIA, so it only
ever shows models your key can actually reach.

You can still paste keys in **Settings**, or set them in `.env` before first launch.
Environment variables always win over the stored value.

## 3. Run

Double-click **`start.bat`**. It opens:

* the KHAN AI Core backend on `http://127.0.0.1:8000` (API docs at `/docs`)
* the KHAN AI interface on `http://localhost:4000`

Open <http://localhost:4000> in Chrome or Edge and you are live.

---

## Using KHAN AI

Type a request in the command bar (or press the microphone button and speak) and press **Execute**.

Examples:

* `Check my CPU and RAM usage and tell me if anything looks abnormal`
* `Create a folder C:\Projects\demo and put a hello.txt file inside it`
* `Research the top 5 Python web frameworks and write a comparison report to my Desktop`
* `Build a small portfolio website in C:\Projects\portfolio with HTML and CSS, run it and verify it loads`
* `Find all PDF files in my Documents folder`

Watch the **Live Activity** panel to see each plan step, the agent that owns it and the
tool it called. The orb changes state: `READY → THINKING → EXECUTING → READY`.

### Approvals

Dangerous actions (deleting data, security changes, sending, purchasing) are blocked and
placed in **Approvals**. Nothing happens until you press **Approve**. There is always a
**Stop** button, and every action is recorded in the activity log.

### Voice

KHAN AI ships with a **free, unlimited, key-less** voice stack and treats ElevenLabs as
an optional upgrade:

| Layer | Default (free) | Upgrade (optional) |
|---|---|---|
| **Speech out** | **Microsoft Edge neural voices** (`edge-tts`) — 300+ voices, no key, no quota, no account | ElevenLabs (premium realism, 10k free characters/month) |
| **Speech in** | **Browser Web Speech API** — runs inside Chrome/Edge, nothing to install | ElevenLabs Scribe |

How it behaves out of the box:

* The **Voice Comms** tab has an engine switch: `EDGE · FREE` or `ELEVENLABS`.
* With no keys at all, KHAN AI records from the microphone, transcribes with the
  browser's own recognition, and answers with Edge neural voices. Zero configuration.
* Bind an ElevenLabs key in **Credential Uplink** and the premium engine becomes
  available in the same switch; press **Preview** to hear any voice before you commit.
* The backend picks the engine automatically: ElevenLabs when its key is bound,
  otherwise Edge. `POST /api/voice/tts` accepts `{"engine": "edge" | "elevenlabs"}`
  to force one.

`pip install edge-tts` is all that is needed for the free engine; it is already listed
in `requirements.txt`.

Wake word, speaking rate and STT language live in Settings. Speech output can be muted
from the speaker icon in the top bar.

### The tactical interface

The dashboard is styled as a mission console: a live HUD strip (clock, node id, neural
link state, audio state, CPU/RAM, pending approvals), a radar-swept reticle around the
core orb, a six-cell telemetry strip (task id, plan steps, active step, agents,
memories, threat level) and a **Threat Matrix** that shows which subsystems are linked.
The threat badge in the header escalates to `ACTIVE` while a task runs and to `ELEVATED`
when something errors or an approval is waiting.

---

## Project structure

```
khanai/                 Python backend
  server.py             FastAPI app (REST + SSE + WebSocket)
  orchestrator.py       plan -> delegate -> verify -> deliver
  agents/               9 specialist agents (PC, research, coding, file, comms, memory, monitor, QA)
  llm/providers.py      provider-independent AI brain (NVIDIA NIM / Gemini / Ollama / OpenAI / custom)
  llm/offline.py        deterministic fallback engine (labelled offline-fallback)
  tools/                filesystem, shell, system, browser, desktop, documents, tool registry
  memory.py             long-term memory + semantic search
  permissions.py        risk classification + approval queue
  events.py             live event bus
  voice/engine.py       local STT / TTS orchestration
  voice/elevenlabs.py   ElevenLabs TTS + Scribe STT
src/                    Next.js interface (React + Tailwind + Framer Motion)
  app/page.tsx          KHAN AI tactical command center
  components/khan/orb.tsx  animated AI core
  components/khan/credentials.tsx  API key uplink panel
  components/khan/voice-console.tsx  ElevenLabs capture / emit console
  lib/khan-api.ts       typed API client
```

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | service + provider status |
| GET | `/api/system` | CPU / RAM / disk / processes |
| POST | `/api/chat` | direct AI conversation |
| POST | `/api/task/plan` | preview the plan for a request |
| POST | `/api/task/run` | run a request synchronously |
| POST | `/api/task/run/stream` | run a request, stream progress over SSE |
| GET | `/api/events` | live agent activity (SSE) |
| GET/POST/PATCH/DELETE | `/api/memory` | memory CRUD + search |
| GET/PATCH | `/api/settings` | provider, model, voice, permissions |
| GET | `/api/approvals` | pending approvals |
| POST | `/api/tools/invoke` | call a single tool (permission-checked) |
| GET | `/api/self-improvement` | failure analysis and stored workflow improvements |
| POST | `/api/self-improvement/analyze` | re-scan failures and store new proposals |
| GET | `/api/keys` | credential status for every provider (never the values) |
| POST | `/api/keys/{name}` | store or clear an API key from the UI |
| GET | `/api/nvidia/models` | live NIM model catalogue |
| POST | `/api/nvidia/test` | real NVIDIA completion to validate the key |
| GET | `/api/voice/status` | voice engine + ElevenLabs configuration |
| GET | `/api/voice/voices` | ElevenLabs voice list |
| POST | `/api/voice/tts` | synthesise speech (returns MP3) |
| POST | `/api/voice/stt` | transcribe uploaded audio |
| POST | `/api/voice/test` | validate the ElevenLabs key |

## Testing

```
.venv\Scripts\python -m pytest -q
```

The suite covers the memory store, permission gating, the tool registry, the orchestrator
planner and the API surface.

## Packaging for Windows

```
.venv\Scripts\pip install pyinstaller
.venv\Scripts\pyinstaller --noconfirm --onefile --name khanai-core khanai\__main__.py
```

The result is `dist\khanai-core.exe`. The interface can be exported with
`bun run build` (Next.js static export) and served by the backend from `frontend\dist`.

## Security notes

* API keys are stored in a local SQLite file (`data/khanai.db`) and are never sent to the
  browser — the UI only sees a boolean "configured" flag.
* No screen, microphone or keyboard recording happens without the user pressing the mic
  button.
* The agent never bypasses Windows security or access controls.
* Set `allow_high_risk` to **off** in Settings to keep destructive actions locked.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "CORE OFFLINE" in the header | Backend not running — run `start.bat` or `.venv\Scripts\python -m uvicorn khanai.server:app --port 8000` |
| "No AI provider is configured" | Add a key in the **Credential Uplink** panel, or start Ollama |
| Research agent returns an error | Run `python -m playwright install chromium` |
| Microphone does nothing | Use Chrome/Edge and allow microphone access; some browsers lack speech recognition |
| "NEURAL LINK OFFLINE" in the HUD | No NVIDIA key bound — open **Credential Uplink** and paste it, then press **Test** |
| "AUDIO DEGRADED" in the HUD | No ElevenLabs key — voice falls back to the browser engine until one is bound |
