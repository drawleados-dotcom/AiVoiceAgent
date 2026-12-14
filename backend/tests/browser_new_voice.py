"""Optional browser smoke test. Requires Playwright + Chromium and Vite on localhost:5187
with VITE_API_BASE_URL=http://localhost:8197. All DB state is in memory; AI is a test fixture.
Run from backend: python tests/browser_new_voice.py
"""
import os
from contextlib import asynccontextmanager
from pathlib import Path
import sys
import tempfile
import threading
import time
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_new_voice import NewVoiceTests
from app.core.config import settings
from playwright.sync_api import sync_playwright, expect
import uvicorn


@asynccontextmanager
async def isolated_lifespan(app):
    # Never bootstrap the actual application database in this test harness.
    yield


def main():
    settings.cors_origins = "http://localhost:5187"
    settings.gemini_api_key = ""
    fixture = NewVoiceTests()
    fixture.setUp()
    fixture.app.router.lifespan_context = isolated_lifespan
    server = uvicorn.Server(uvicorn.Config(fixture.app, host="127.0.0.1", port=8197, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(100):
        if server.started: break
        time.sleep(.05)
    assert server.started, "Isolated test backend did not start"
    screenshots = Path(tempfile.mkdtemp(prefix="aios-voice-screenshots-"))
    try:
        with patch("app.services.new_voice.complete", return_value=("Test fixture: I can help with opening hours at 9am.", "test-provider")), sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE"))
            context = browser.new_context(viewport={"width": 1440, "height": 1000})
            context.add_cookies([{"name": settings.session_cookie_name, "value": "token0", "domain": "localhost", "path": "/"}])
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto("http://localhost:5187/new-voice")
            expect(page.get_by_role("heading", name="Agent configuration")).to_be_visible()
            nav = page.locator("aside").get_by_role("link")
            labels = nav.all_text_contents()
            assert labels.index("New Voice Agent") == labels.index("Voice Agent") + 1, labels
            page.get_by_label("Agent name", exact=True).fill("Browser smoke agent")
            page.get_by_role("button", name="Save agent", exact=True).click()
            expect(page.get_by_text("Agent saved.", exact=True)).to_be_visible()
            page.reload()
            expect(page.get_by_label("Agent name", exact=True)).to_have_value("Browser smoke agent")
            page.get_by_text("2. Knowledge base & memory", exact=True).click()
            page.get_by_label("Upload knowledge document").set_input_files({"name": "hours.txt", "mimeType": "text/plain", "buffer": b"Opening hours are 9am"})
            expect(page.get_by_text("hours.txt", exact=False)).to_be_visible()
            page.get_by_label("Test message").fill("What are your opening hours?")
            page.get_by_role("button", name="Send message", exact=True).click()
            expect(page.get_by_role("log", name="Chat transcript")).to_contain_text("Test fixture: I can help")
            page.get_by_role("tab", name="Simulation", exact=True).click()
            page.get_by_role("button", name="Save test suite", exact=True).click()
            expect(page.get_by_text('"saved": true', exact=False)).to_be_visible()
            page.get_by_role("button", name="Run scenarios", exact=True).click()
            expect(page.get_by_text('"passed": true', exact=False)).to_be_visible()
            page.get_by_role("tab", name="Audio", exact=True).click()
            expect(page.get_by_role("button", name="Start call", exact=True)).to_be_disabled()
            expect(page.get_by_text("Unavailable: configure", exact=False)).to_be_visible()
            page.get_by_role("tab", name="Chat", exact=True).click()
            page.get_by_text("2. Knowledge base & memory", exact=True).click()
            page.screenshot(path=str(screenshots / "desktop-default.png"), full_page=True)
            for mode in ("dark", "custom"):
                page.evaluate("async mode => { const m = await import('/src/lib/theme.ts'); m.announceTheme({mode, custom: m.DEFAULT_CUSTOM}); }", mode)
                page.screenshot(path=str(screenshots / f"desktop-{mode}.png"), full_page=True)
            for width in (768, 390):
                page.set_viewport_size({"width": width, "height": 844})
                page.screenshot(path=str(screenshots / f"responsive-{width}.png"), full_page=True)
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), f"Horizontal overflow at {width}px"
            assert not errors, errors
            browser.close()
        print("PASS: create/save/reload, navigation order, upload, chat, simulation, test-suite persistence, unavailable audio, three themes, tablet/mobile overflow, no JavaScript exceptions.")
        print(f"Screenshots: {screenshots}")
    finally:
        server.should_exit = True
        thread.join(timeout=5)
        fixture.tearDown()


if __name__ == "__main__":
    main()
