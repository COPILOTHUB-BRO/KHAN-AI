"""Playwright-backed browser automation with a graceful fallback.

The browser agent can search the web, read pages and fill forms. Purchases,
publications and message sends still require explicit user approval.
"""

from __future__ import annotations

import asyncio
import re
from typing import Any

try:  # optional dependency
    from playwright.async_api import async_playwright  # type: ignore
except Exception:  # pragma: no cover
    async_playwright = None  # type: ignore


class BrowserUnavailable(RuntimeError):
    pass


class BrowserSession:
    """Singleton Playwright session that reuses the browser process."""

    def __init__(self) -> None:
        self._playwright = None
        self._browser = None
        self._context = None
        self._lock = asyncio.Lock()

    async def _ensure(self) -> None:
        async with self._lock:
            if self._browser is not None:
                return
            if async_playwright is None:
                raise BrowserUnavailable(
                    "Playwright is not installed. Run: pip install playwright && playwright install chromium"
                )
            self._playwright = await async_playwright().start()
            try:
                self._browser = await self._playwright.chromium.launch(headless=False)
            except Exception:
                self._browser = await self._playwright.chromium.launch(headless=True)
            self._context = await self._browser.new_context(
                viewport={"width": 1440, "height": 900}
            )

    async def close(self) -> None:
        async with self._lock:
            if self._context:
                await self._context.close()
            if self._browser:
                await self._browser.close()
            if self._playwright:
                await self._playwright.stop()
            self._playwright = self._browser = self._context = None

    async def open(self, url: str | None = None) -> dict[str, Any]:
        await self._ensure()
        page = await self._context.new_page()
        if url:
            await page.goto(url, wait_until="domcontentloaded", timeout=45000)
        title = await page.title()
        return {"ok": True, "url": page.url, "title": title}

    async def navigate(self, url: str) -> dict[str, Any]:
        await self._ensure()
        page = await self._context.new_page()
        await page.goto(url, wait_until="domcontentloaded", timeout=45000)
        return {"ok": True, "url": page.url, "title": await page.title()}

    async def search(self, query: str, engine: str = "duckduckgo") -> dict[str, Any]:
        engines = {
            "duckduckgo": "https://duckduckgo.com/?q=",
            "google": "https://www.google.com/search?q=",
            "bing": "https://www.bing.com/search?q=",
        }
        base = engines.get(engine.lower(), engines["duckduckgo"])
        from urllib.parse import quote_plus

        await self._ensure()
        page = await self._context.new_page()
        await page.goto(base + quote_plus(query), wait_until="domcontentloaded", timeout=45000)
        await page.wait_for_timeout(1500)
        links = await page.eval_on_selector_all(
            "a[href]",
            """els => els.map(e => ({text: (e.innerText||'').trim(), href: e.href}))
               .filter(x => x.text && x.href.startsWith('http')).slice(0, 40)""",
        )
        body = await page.evaluate("() => document.body.innerText")
        return {
            "ok": True,
            "query": query,
            "engine": engine,
            "results": links,
            "text": (body or "")[:8000],
        }

    async def extract_text(self, url: str, max_chars: int = 20000) -> dict[str, Any]:
        await self._ensure()
        page = await self._context.new_page()
        await page.goto(url, wait_until="domcontentloaded", timeout=45000)
        try:
            await page.wait_for_load_state("networkidle", timeout=10000)
        except Exception:
            pass
        text = await page.evaluate("() => document.body.innerText")
        title = await page.title()
        return {
            "ok": True,
            "url": page.url,
            "title": title,
            "text": (text or "")[:max_chars],
        }

    async def fill_form(self, url: str, fields: dict[str, str], submit: bool = False) -> dict[str, Any]:
        await self._ensure()
        page = await self._context.new_page()
        await page.goto(url, wait_until="domcontentloaded", timeout=45000)
        filled = []
        for selector, value in fields.items():
            try:
                await page.fill(selector, value, timeout=8000)
                filled.append(selector)
            except Exception as exc:
                return {"ok": False, "error": f"Could not fill {selector}: {exc}", "filled": filled}
        if submit:
            await page.keyboard.press("Enter")
            await page.wait_for_timeout(2500)
        return {"ok": True, "filled": filled, "url": page.url, "submitted": submit}

    async def screenshot(self, url: str | None = None, path: str | None = None) -> dict[str, Any]:
        await self._ensure()
        page = await self._context.new_page()
        if url:
            await page.goto(url, wait_until="domcontentloaded", timeout=45000)
        target = path or "khanai_screenshot.png"
        await page.screenshot(path=target, full_page=True)
        return {"ok": True, "path": target, "url": page.url}


session = BrowserSession()


async def search_web(query: str, engine: str = "duckduckgo") -> dict[str, Any]:
    try:
        return await session.search(query, engine)
    except BrowserUnavailable as exc:
        return {"ok": False, "error": str(exc), "requires": "pip install playwright && playwright install chromium"}


async def read_page(url: str) -> dict[str, Any]:
    try:
        return await session.extract_text(url)
    except BrowserUnavailable as exc:
        return {"ok": False, "error": str(exc)}


async def fill_form(url: str, fields: dict[str, str], submit: bool = False) -> dict[str, Any]:
    try:
        return await session.fill_form(url, fields, submit)
    except BrowserUnavailable as exc:
        return {"ok": False, "error": str(exc)}


async def navigate(url: str) -> dict[str, Any]:
    try:
        return await session.navigate(url)
    except BrowserUnavailable as exc:
        return {"ok": False, "error": str(exc)}


async def open_browser(url: str | None = None) -> dict[str, Any]:
    try:
        return await session.open(url)
    except BrowserUnavailable as exc:
        return {"ok": False, "error": str(exc)}


def extract_links(html: str) -> list[dict[str, str]]:
    pattern = re.compile(r'<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>', re.DOTALL | re.IGNORECASE)
    out = []
    for href, text in pattern.findall(html):
        clean = re.sub(r"<[^>]+>", "", text).strip()
        if clean:
            out.append({"href": href, "text": clean})
    return out
