"""
DANER Browser Automation - Adapted from JARVIS (MIT License)
Playwright-based browser automation for Windows.
"""
import asyncio
import base64
import logging
from pathlib import Path
from typing import Any

from daner.config import BROWSER_PROFILE_DIR, BROWSER_TIMEOUT_MS, PLAYWRIGHT_HEADLESS

logger = logging.getLogger("daner.tools.browser")

_browser_state: dict[str, Any] = {
    "playwright": None,
    "browser": None,
    "context": None,
    "page": None,
    "initialized": False,
}


async def _ensure_playwright() -> bool:
    if _browser_state["initialized"]:
        return True
    try:
        from playwright.async_api import async_playwright
        pw = await async_playwright().start()
        _browser_state["playwright"] = pw
        BROWSER_PROFILE_DIR.mkdir(parents=True, exist_ok=True)

        browser = await pw.chromium.launch_persistent_context(
            user_data_dir=str(BROWSER_PROFILE_DIR),
            headless=PLAYWRIGHT_HEADLESS,
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )
        _browser_state["browser"] = browser

        pages = browser.pages
        if pages:
            _browser_state["context"] = browser
            _browser_state["page"] = pages[0]
        else:
            page = await browser.new_page()
            _browser_state["context"] = browser
            _browser_state["page"] = page

        _browser_state["initialized"] = True
        logger.info("Browser agent initialized (persistent profile, headless=%s)", PLAYWRIGHT_HEADLESS)
        return True
    except ImportError:
        logger.error("Playwright not installed. Run: pip install playwright && playwright install chromium")
        return False
    except Exception as e:
        logger.error("Failed to initialize browser: %s", e)
        return False


async def _get_page():
    if not _browser_state["page"]:
        await _ensure_playwright()
    page = _browser_state["page"]
    if page and page.is_closed():
        browser = _browser_state["browser"]
        page = await browser.new_page()
        _browser_state["page"] = page
    return page


# ── Tool implementations ──

async def browser_open_url(url: str, **kwargs) -> dict:
    await _ensure_playwright()
    page = await _get_page()
    try:
        await page.goto(url, timeout=BROWSER_TIMEOUT_MS, wait_until="domcontentloaded")
        title = await page.title()
        return {"success": True, "page_title": title, "url": url}
    except Exception as e:
        logger.error("browser_open_url failed: %s", e)
        return {"success": False, "error": str(e), "url": url}


async def browser_navigate(url: str, **kwargs) -> dict:
    return await browser_open_url(url, **kwargs)


async def browser_click(selector: str, selector_type: str = "css", frame: str | None = None, **kwargs) -> dict:
    await _ensure_playwright()
    page = await _get_page()
    try:
        if selector_type == "accessible_name":
            locator = page.get_by_text(selector, exact=True)
        elif selector_type == "visible_text":
            locator = page.get_by_text(selector)
        elif selector_type == "role":
            locator = page.get_by_role(selector)
        elif selector_type == "xpath":
            locator = page.locator(f"xpath={selector}")
        else:
            locator = page.locator(selector)

        await locator.click(timeout=BROWSER_TIMEOUT_MS)
        return {"success": True, "element": selector}
    except Exception as e:
        logger.error("browser_click failed: %s", e)
        return {"success": False, "error": str(e), "element": selector}


async def browser_type(selector: str, text: str, clear_first: bool = True, **kwargs) -> dict:
    await _ensure_playwright()
    page = await _get_page()
    try:
        locator = page.locator(selector)
        if clear_first:
            await locator.fill("")
        await locator.type(text)
        return {"success": True, "characters_typed": len(text)}
    except Exception as e:
        logger.error("browser_type failed: %s", e)
        return {"success": False, "error": str(e), "characters_typed": 0}


async def browser_read_page(max_chars: int = 10000, **kwargs) -> dict:
    await _ensure_playwright()
    page = await _get_page()
    try:
        content = await page.evaluate(f"() => document.body.innerText.slice(0, {max_chars})")
        title = await page.title()
        url = page.url
        return {"content": content, "url": url, "title": title}
    except Exception as e:
        logger.error("browser_read_page failed: %s", e)
        return {"content": "", "error": str(e), "url": "", "title": ""}


async def browser_screenshot(full_page: bool = False, **kwargs) -> dict:
    await _ensure_playwright()
    page = await _get_page()
    try:
        screenshot_bytes = await page.screenshot(full_page=full_page)
        b64 = base64.b64encode(screenshot_bytes).decode("utf-8")
        path = str(BROWSER_PROFILE_DIR / f"screenshot_{asyncio.get_event_loop().time()}.png")
        Path(path).write_bytes(screenshot_bytes)
        return {"screenshot_base64": b64, "path": path}
    except Exception as e:
        logger.error("browser_screenshot failed: %s", e)
        return {"success": False, "error": str(e)}


async def browser_switch_tab(identifier: str, by: str = "index", **kwargs) -> dict:
    await _ensure_playwright()
    browser = _browser_state["browser"]
    try:
        if by == "index":
            pages = browser.pages
            idx = int(identifier)
            if 0 <= idx < len(pages):
                page = pages[idx]
                await page.bring_to_front()
                _browser_state["page"] = page
                return {"success": True, "tab_title": await page.title()}
            return {"success": False, "error": f"Tab index {idx} out of range"}
        elif by == "title":
            for p in browser.pages:
                if identifier.lower() in (await p.title()).lower():
                    await p.bring_to_front()
                    _browser_state["page"] = p
                    return {"success": True, "tab_title": await p.title()}
            return {"success": False, "error": f"No tab with title '{identifier}'"}
    except Exception as e:
        logger.error("browser_switch_tab failed: %s", e)
        return {"success": False, "error": str(e)}


async def browser_close(**kwargs) -> dict:
    try:
        if _browser_state["browser"]:
            await _browser_state["browser"].close()
        _browser_state["initialized"] = False
        _browser_state["page"] = None
        _browser_state["context"] = None
        _browser_state["browser"] = None
        return {"success": True}
    except Exception as e:
        logger.error("browser_close failed: %s", e)
        return {"success": False, "error": str(e)}


async def browser_fill_form(fields: dict, submit: bool = False, **kwargs) -> dict:
    await _ensure_playwright()
    page = await _get_page()
    filled = 0
    try:
        for selector, value in fields.items():
            try:
                locator = page.locator(selector)
                await locator.fill(str(value))
                filled += 1
            except Exception as e:
                logger.warning("Failed to fill field %s: %s", selector, e)
        if submit:
            try:
                await page.keyboard.press("Enter")
            except Exception:
                pass
        return {"success": True, "fields_filled": filled}
    except Exception as e:
        logger.error("browser_fill_form failed: %s", e)
        return {"success": False, "error": str(e), "fields_filled": filled}


async def browser_scroll(direction: str = "down", amount: int = 5, **kwargs) -> dict:
    await _ensure_playwright()
    page = await _get_page()
    try:
        if direction == "down":
            await page.evaluate(f"window.scrollBy(0, {amount * 100})")
        else:
            await page.evaluate(f"window.scrollBy(0, -{amount * 100})")
        return {"success": True}
    except Exception as e:
        logger.error("browser_scroll failed: %s", e)
        return {"success": False, "error": str(e)}


async def browser_upload_file(selector: str, file_path: str, **kwargs) -> dict:
    await _ensure_playwright()
    page = await _get_page()
    try:
        await page.set_input_files(selector, file_path)
        return {"success": True, "filename": file_path}
    except Exception as e:
        logger.error("browser_upload_file failed: %s", e)
        return {"success": False, "error": str(e), "filename": file_path}


async def browser_download(url: str, save_path: str | None = None, **kwargs) -> dict:
    # Try direct HTTP download first when a full URL is provided
    if url.startswith(("http://", "https://")):
        try:
            import httpx
            from urllib.parse import urlparse
            async with httpx.AsyncClient(follow_redirects=True, timeout=30.0) as client:
                resp = await client.get(url)
                if resp.status_code == 200 and resp.content:
                    fname = Path(urlparse(str(resp.url)).path).name or "download.bin"
                    out = Path(save_path) if save_path else (BROWSER_PROFILE_DIR / fname)
                    out.parent.mkdir(parents=True, exist_ok=True)
                    out.write_bytes(resp.content)
                    return {"success": True, "saved_path": str(out), "size_bytes": len(resp.content)}
        except Exception:
            pass

    await _ensure_playwright()
    page = await _get_page()
    try:
        async with page.expect_download() as download_info:
            await page.click(f"a[href='{url}']", timeout=5000)
        download = await download_info.value
        if not save_path:
            save_path = str(BROWSER_PROFILE_DIR / download.suggested_filename)
        await download.save_as(save_path)
        size = Path(save_path).stat().st_size if Path(save_path).exists() else 0
        return {"success": True, "saved_path": save_path, "size_bytes": size}
    except Exception as e:
        logger.error("browser_download failed: %s", e)
        return {"success": False, "error": str(e), "saved_path": save_path or ""}


async def browser_list_tabs(**kwargs) -> dict:
    await _ensure_playwright()
    browser = _browser_state["browser"]
    try:
        tabs = [
            {"index": i, "title": await p.title(), "url": p.url}
            for i, p in enumerate(browser.pages)
        ]
        return {"tabs": tabs}
    except Exception as e:
        return {"tabs": [], "error": str(e)}


async def browser_close_tab(identifier: str, by: str = "index", **kwargs) -> dict:
    await _ensure_playwright()
    browser = _browser_state["browser"]
    try:
        pages = browser.pages
        if by == "index":
            idx = int(identifier)
            if 0 <= idx < len(pages):
                await pages[idx].close()
                if browser.pages:
                    _browser_state["page"] = browser.pages[0]
                return {"success": True}
            return {"success": False, "error": f"Tab index {idx} out of range"}
        for p in pages:
            if identifier.lower() in (await p.title()).lower():
                await p.close()
                if browser.pages:
                    _browser_state["page"] = browser.pages[0]
                return {"success": True}
        return {"success": False, "error": f"No tab matching '{identifier}'"}
    except Exception as e:
        return {"success": False, "error": str(e)}


async def browser_search_web(query: str, engine: str = "duckduckgo", **kwargs) -> dict:
    """Fast web/paper search via HTTP (falls back to Playwright if needed)."""
    import html as py_html
    import re
    from urllib.parse import quote_plus

    q = query.strip()
    eng = engine.lower().strip()
    if eng in {"duckduckgo", "google"}:
        try:
            import httpx
            async with httpx.AsyncClient(timeout=8.0, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0"}) as client:
                # If searching for academic papers, query arXiv API directly for instant structured results
                if any(w in q.lower() for w in ("paper", "papers", "arxiv", "research paper")):
                    arx = await client.get(f"https://export.arxiv.org/api/query?search_query=all:{quote_plus(q)}&start=0&max_results=5")
                    if arx.status_code == 200 and "<entry>" in arx.text:
                        titles = re.findall(r"<title>(.*?)</title>", arx.text, re.S)[1:6]
                        summaries = re.findall(r"<summary>(.*?)</summary>", arx.text, re.S)[:5]
                        links = re.findall(r"<id>(http://arxiv\.org/abs/.*?)</id>", arx.text)[:5]
                        structured = [
                            {
                                "title": " ".join(py_html.unescape(t).split()),
                                "url": links[i] if i < len(links) else "",
                            }
                            for i, t in enumerate(titles)
                        ]
                        items = [
                            f"- {s['title']} ({s['url']}): {' '.join(py_html.unescape(summaries[i]).split())[:180]}"
                            for i, s in enumerate(structured)
                        ]
                        if items:
                            return {"success": True, "url": "https://arxiv.org", "title": f"arXiv: {q}", "content": "\n".join(items), "results": structured}

                resp = await client.get(f"https://html.duckduckgo.com/html/?q={quote_plus(q)}")
                if resp.status_code == 200 and resp.text:
                    links = re.findall(r'<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', resp.text, re.S)
                    snippets = re.findall(r'<a[^>]*class="result__snippet"[^>]*>(.*?)</a>', resp.text, re.S)
                    results = []
                    structured_ddg = []
                    for i, (href, title_html) in enumerate(links[:6]):
                        title_txt = re.sub(r"<[^>]+>", "", py_html.unescape(title_html)).strip()
                        snip_txt = re.sub(r"<[^>]+>", "", py_html.unescape(snippets[i])).strip() if i < len(snippets) else ""
                        results.append(f"{i+1}. {title_txt} ({href})\n   {snip_txt}")
                        structured_ddg.append({"title": title_txt, "url": href})
                    if results:
                        return {"success": True, "url": f"https://duckduckgo.com/?q={quote_plus(q)}", "title": f"Search: {q}", "content": "\n".join(results), "results": structured_ddg}
        except Exception as e:
            logger.debug("Fast HTTP search failed, falling back to Playwright: %s", e)

    q_enc = quote_plus(q)
    urls = {
        "google": f"https://www.google.com/search?q={q_enc}",
        "duckduckgo": f"https://html.duckduckgo.com/html/?q={q_enc}",
        "youtube": f"https://www.youtube.com/results?search_query={q_enc}",
        "github": f"https://github.com/search?q={q_enc}",
    }
    target = urls.get(eng, urls["duckduckgo"])
    nav = await browser_open_url(target)
    if not nav.get("success"):
        return nav
    page_data = await browser_read_page(max_chars=8000)
    return {
        "success": True,
        "url": page_data.get("url", target),
        "title": page_data.get("title", ""),
        "content": page_data.get("content", ""),
    }


async def browser_extract_links(max_links: int = 40, **kwargs) -> dict:
    await _ensure_playwright()
    page = await _get_page()
    try:
        links = await page.evaluate(
            f"""() => Array.from(document.querySelectorAll('a[href]'))
                .slice(0, {int(max_links)})
                .map(a => ({{ text: (a.innerText || '').trim().slice(0, 100), href: a.href }}))"""
        )
        return {"links": links}
    except Exception as e:
        return {"links": [], "error": str(e)}


async def browser_execute_js(script: str, **kwargs) -> dict:
    await _ensure_playwright()
    page = await _get_page()
    try:
        result = await page.evaluate(script)
        return {"result": str(result)}
    except Exception as e:
        logger.error("browser_execute_js failed: %s", e)
        return {"success": False, "error": str(e)}


# ── Tool registry mappings ──
BROWSER_TOOLS = {
    "browser.open_url": browser_open_url,
    "browser.navigate": browser_navigate,
    "browser.click": browser_click,
    "browser.type": browser_type,
    "browser.read_page": browser_read_page,
    "browser.screenshot": browser_screenshot,
    "browser.switch_tab": browser_switch_tab,
    "browser.close": browser_close,
    "browser.fill_form": browser_fill_form,
    "browser.scroll": browser_scroll,
    "browser.upload_file": browser_upload_file,
    "browser.download": browser_download,
    "browser.list_tabs": browser_list_tabs,
    "browser.close_tab": browser_close_tab,
    "browser.search_web": browser_search_web,
    "browser.extract_links": browser_extract_links,
    "browser.execute_js": browser_execute_js,
}