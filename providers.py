"""Provider-independent AI brain.

Every provider implements `LLMProvider`. The rest of KHAN AI only talks to
`get_provider()` / `complete()`, so the brain can be swapped without touching
any other module.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from ..config import get_settings, google_api_key
from ..privacy import scrub_messages


class ProviderError(RuntimeError):
    """Raised when a provider call fails."""


@dataclass
class ChatMessage:
    role: str  # system | user | assistant
    content: str

    def as_dict(self) -> dict[str, str]:
        return {"role": self.role, "content": self.content}


@dataclass
class LLMResponse:
    text: str
    provider: str
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    raw: dict[str, Any] | None = None

    @property
    def usage(self) -> dict[str, int]:
        return {
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
        }


class LLMProvider(Protocol):
    name: str

    def available(self) -> bool: ...

    async def complete(self, messages: list[ChatMessage], **kwargs: Any) -> LLMResponse: ...


class GeminiProvider:
    """Google Gemini via the Generative Language REST API."""

    name = "gemini"

    def __init__(self) -> None:
        self.base = "https://generativelanguage.googleapis.com/v1beta"

    def _key(self) -> str:
        return google_api_key()

    def available(self) -> bool:
        return bool(self._key())

    async def complete(self, messages: list[ChatMessage], **kwargs: Any) -> LLMResponse:
        key = self._key()
        if not key:
            raise ProviderError("Gemini API key is not configured")
        settings = get_settings()
        model = kwargs.get("model") or settings.get("gemini_model")
        system = "\n".join(m.content for m in messages if m.role == "system")
        contents = [
            {"role": "user" if m.role != "assistant" else "model",
             "parts": [{"text": m.content}]}
            for m in messages
            if m.role != "system"
        ]
        payload: dict[str, Any] = {
            "contents": contents,
            "generationConfig": {
                "temperature": kwargs.get("temperature", settings.get("temperature")),
                "maxOutputTokens": kwargs.get("max_tokens", settings.get("max_tokens")),
            },
        }
        if system:
            payload["systemInstruction"] = {"parts": [{"text": system}]}
        url = f"{self.base}/models/{model}:generateContent?key={key}"
        async with httpx.AsyncClient(timeout=kwargs.get("timeout", 120)) as client:
            resp = await client.post(url, json=payload)
            if resp.status_code >= 400:
                raise ProviderError(f"Gemini error {resp.status_code}: {resp.text[:400]}")
            data = resp.json()
        try:
            text = "".join(
                part.get("text", "")
                for cand in data.get("candidates", [])
                for part in cand.get("content", {}).get("parts", [])
            )
        except Exception as exc:  # pragma: no cover - defensive
            raise ProviderError(f"Unexpected Gemini payload: {exc}") from exc
        usage = data.get("usageMetadata", {})
        return LLMResponse(
            text=text,
            provider=self.name,
            model=model,
            input_tokens=int(usage.get("promptTokenCount", 0)),
            output_tokens=int(usage.get("candidatesTokenCount", 0)),
            raw=data,
        )


class OpenAICompatibleProvider:
    """Any OpenAI-compatible chat completions endpoint.

    Used for NVIDIA NIM, OpenAI itself, LM Studio, vLLM and custom providers.
    """

    name = "openai_compatible"

    def __init__(
        self,
        provider_name: str,
        base_url: str,
        api_key: str,
        default_model: str,
        model_key: str | None = None,
        require_key: bool = True,
    ) -> None:
        self.name = provider_name
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.default_model = default_model
        self.model_key = model_key
        self.require_key = require_key

    def available(self) -> bool:
        if not self.base_url:
            return False
        if self.require_key and not self.api_key:
            return False
        return True

    def _model(self, override: str | None = None) -> str:
        if override:
            return override
        settings = get_settings()
        if self.model_key:
            return str(settings.get(self.model_key, self.default_model))
        return self.default_model

    async def complete(self, messages: list[ChatMessage], **kwargs: Any) -> LLMResponse:
        settings = get_settings()
        model = self._model(kwargs.get("model"))
        payload = {
            "model": model,
            "messages": [m.as_dict() for m in messages],
            "temperature": kwargs.get("temperature", settings.get("temperature")),
            "max_tokens": kwargs.get("max_tokens", settings.get("max_tokens")),
            "stream": False,
        }
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        async with httpx.AsyncClient(timeout=kwargs.get("timeout", 120)) as client:
            resp = await client.post(
                f"{self.base_url}/chat/completions", json=payload, headers=headers
            )
            if resp.status_code >= 400:
                raise ProviderError(
                    f"{self.name} error {resp.status_code}: {resp.text[:400]}"
                )
            data = resp.json()
        choices = data.get("choices") or []
        if not choices:
            raise ProviderError(f"{self.name} returned no choices")
        message = choices[0].get("message") or {}
        text = message.get("content") or ""
        if not text.strip():
            # Reasoning models (Nemotron reasoning, Inkling, DeepSeek-R1, ...)
            # can return the answer in `reasoning_content` with an empty
            # `content` field, so fall back to it.
            text = message.get("reasoning_content") or ""
        usage = data.get("usage", {})
        return LLMResponse(
            text=text,
            provider=self.name,
            model=model,
            input_tokens=int(usage.get("prompt_tokens", 0)),
            output_tokens=int(usage.get("completion_tokens", 0)),
            raw=data,
        )


class NvidiaProvider(OpenAICompatibleProvider):
    """NVIDIA NIM - the default KHAN AI brain.

    Uses the OpenAI-compatible surface at integrate.api.nvidia.com plus the
    model catalogue endpoint so every NIM model can be selected at runtime.
    """

    name = "nvidia"
    BASE = "https://integrate.api.nvidia.com/v1"

    # Curated catalogue of strong NIM models for agentic work.
    # Offline fallback only: whenever an API key is configured the live
    # /v1/models list is used instead.
    CATALOGUE: list[dict[str, str]] = [
        {"id": "nvidia/llama-3.1-nemotron-70b-instruct", "label": "Nemotron 70B", "tier": "flagship"},
        {"id": "nvidia/nemotron-4-340b-instruct", "label": "Nemotron 4 340B", "tier": "flagship"},
        {"id": "meta/llama-3.3-70b-instruct", "label": "Llama 3.3 70B", "tier": "flagship"},
        {"id": "meta/llama-3.1-405b-instruct", "label": "Llama 3.1 405B", "tier": "flagship"},
        {"id": "meta/llama-3.1-70b-instruct", "label": "Llama 3.1 70B", "tier": "balanced"},
        {"id": "meta/llama-3.1-8b-instruct", "label": "Llama 3.1 8B", "tier": "fast"},
        {"id": "qwen/qwen2.5-coder-32b-instruct", "label": "Qwen2.5 Coder 32B", "tier": "coding"},
        {"id": "deepseek-ai/deepseek-r1", "label": "DeepSeek R1", "tier": "reasoning"},
        {"id": "mistralai/mistral-large-2411", "label": "Mistral Large", "tier": "balanced"},
        {"id": "openai/gpt-oss-120b", "label": "GPT-OSS 120B", "tier": "reasoning"},
    ]

    # Model used when nothing has been configured yet.
    DEFAULT_MODEL = "nvidia/llama-3.1-nemotron-70b-instruct"

    def __init__(self) -> None:
        settings = get_settings()
        super().__init__(
            provider_name="nvidia",
            base_url=self.BASE,
            api_key=str(settings.get("nvidia_api_key") or ""),
            default_model=str(settings.get("nvidia_model") or self.DEFAULT_MODEL),
            model_key="nvidia_model",
        )

    async def list_models(self) -> list[dict[str, str]]:
        """Live model list from NVIDIA, falling back to the curated catalogue."""
        if not self.api_key:
            return list(self.CATALOGUE)
        headers = {"Authorization": f"Bearer {self.api_key}"}
        try:
            async with httpx.AsyncClient(timeout=20) as client:
                resp = await client.get(f"{self.BASE}/models", headers=headers)
            if resp.status_code >= 400:
                return list(self.CATALOGUE)
            payload = resp.json()
            models = payload.get("data") or []
            out: list[dict[str, str]] = []
            for item in models:
                model_id = item.get("id")
                if not model_id:
                    continue
                out.append({"id": model_id, "label": model_id, "tier": "nim"})
            return out or list(self.CATALOGUE)
        except Exception:
            return list(self.CATALOGUE)

    async def test_connection(self) -> dict[str, Any]:
        """Verify the key works with a tiny real completion."""
        if not self.api_key:
            return {"ok": False, "error": "No NVIDIA API key configured"}
        try:
            response = await self.complete(
                [ChatMessage("user", "Reply with the single word: ONLINE")],
                max_tokens=16,
                timeout=45,
            )
            return {
                "ok": True,
                "model": response.model,
                "reply": response.text.strip()[:120],
                "usage": response.usage,
            }
        except Exception as exc:
            return {"ok": False, "error": str(exc)}


class OllamaProvider(OpenAICompatibleProvider):
    """Ollama, using its OpenAI-compatible surface (and native fallback)."""

    name = "ollama"

    def __init__(self) -> None:
        settings = get_settings()
        base = str(settings.get("ollama_base_url") or "http://127.0.0.1:11434/v1")
        super().__init__(
            provider_name="ollama",
            base_url=base,
            api_key="",
            default_model=str(settings.get("ollama_model") or "llama3.1"),
            model_key="ollama_model",
            require_key=False,
        )


class FallbackProvider:
    """Tries a list of providers in order until one succeeds."""

    name = "fallback"

    def __init__(self, providers: list[LLMProvider]) -> None:
        self.providers = providers

    def available(self) -> bool:
        return any(p.available() for p in self.providers)

    async def complete(self, messages: list[ChatMessage], **kwargs: Any) -> LLMResponse:
        errors: list[str] = []
        for provider in self.providers:
            if not provider.available():
                continue
            try:
                return await provider.complete(messages, **kwargs)
            except Exception as exc:
                errors.append(f"{provider.name}: {exc}")
        raise ProviderError("All AI providers failed -> " + " | ".join(errors) or "no provider configured")


def build_provider(name: str | None = None) -> LLMProvider:
    settings = get_settings()
    name = (name or str(settings.get("llm_provider") or "gemini")).lower()
    if name == "gemini":
        return GeminiProvider()
    if name == "nvidia":
        return NvidiaProvider()
    if name == "ollama":
        return OllamaProvider()
    if name == "openai":
        return OpenAICompatibleProvider(
            provider_name="openai",
            base_url="https://api.openai.com/v1",
            api_key=str(settings.get("openai_api_key") or ""),
            default_model=str(settings.get("openai_model") or "gpt-4o-mini"),
            model_key="openai_model",
        )
    if name == "custom":
        return OpenAICompatibleProvider(
            provider_name="custom",
            base_url=str(settings.get("custom_base_url") or ""),
            api_key=str(settings.get("custom_api_key") or ""),
            default_model=str(settings.get("custom_model") or "gpt-4o-mini"),
            model_key="custom_model",
        )
    raise ProviderError(f"Unknown provider: {name}")


def get_provider(name: str | None = None) -> LLMProvider:
    return build_provider(name)


def available_providers() -> list[dict[str, Any]]:
    out = []
    for name in ("gemini", "nvidia", "ollama", "openai", "custom"):
        provider = build_provider(name)
        out.append({"id": name, "available": provider.available()})
    return out


async def complete(messages: list[ChatMessage], **kwargs: Any) -> LLMResponse:
    """Call the active provider, falling back to other configured ones."""
    messages = scrub_messages(messages)
    settings = get_settings()
    primary = build_provider()
    providers: list[LLMProvider] = [primary]
    if kwargs.pop("fallback", True):
        for name in ("gemini", "nvidia", "ollama", "openai", "custom"):
            candidate = build_provider(name)
            if candidate.name != primary.name and candidate.available():
                providers.append(candidate)
    if not any(p.available() for p in providers):
        # No AI provider is configured. Fall back to the deterministic offline
        # engine so the assistant still functions. The response is always
        # labelled "offline-fallback" so the user is never misled.
        from .offline import build_offline_provider

        return await build_offline_provider().complete(messages, **kwargs)
    errors: list[str] = []
    for provider in providers:
        try:
            return await provider.complete(messages, **kwargs)
        except Exception as exc:
            errors.append(f"{provider.name}: {exc}")
    # Every configured provider failed: use the deterministic offline engine
    # rather than leaving the user with a dead interface.
    from .offline import build_offline_provider

    offline = build_offline_provider()
    try:
        response = await offline.complete(messages, **kwargs)
        response.raw = {"fallback_errors": errors, "offline": True}
        return response
    except Exception:
        raise ProviderError(" | ".join(errors))


JSON_BLOCK = re.compile(r"```(?:json)?\s*(.*?)```", re.DOTALL)


def _scan_balanced(text: str) -> str | None:
    """Return the first balanced JSON object/array found in the text.

    A greedy regex breaks on reasoning models that wrap their answer in prose
    containing stray braces, so the braces are matched properly here.
    """
    for index, char in enumerate(text):
        if char not in "{[":
            continue
        opening = char
        closing = "}" if opening == "{" else "]"
        depth = 0
        in_string = False
        escaped = False
        for position in range(index, len(text)):
            current = text[position]
            if in_string:
                if escaped:
                    escaped = False
                elif current == "\\":
                    escaped = True
                elif current == '"':
                    in_string = False
                continue
            if current == '"':
                in_string = True
            elif current == opening:
                depth += 1
            elif current == closing:
                depth -= 1
                if depth == 0:
                    return text[index : position + 1]
    return None


def parse_json(text: str) -> Any:
    """Best-effort extraction of JSON from a model response."""
    candidate = (text or "").strip()
    if not candidate:
        raise ValueError("Model response did not contain valid JSON")

    block = JSON_BLOCK.search(candidate)
    if block:
        candidate = block.group(1).strip()
    try:
        return json.loads(candidate)
    except json.JSONDecodeError:
        pass

    balanced = _scan_balanced(candidate)
    if balanced:
        try:
            return json.loads(balanced)
        except json.JSONDecodeError:
            pass

    raise ValueError("Model response did not contain valid JSON")
