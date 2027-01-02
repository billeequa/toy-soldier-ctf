"""Shared setup for the Chromium suites.

Each section runs in its own browser page, so sections can run in any order and
side by side (see run_browser.py). The game logic, input and menus are real, but
frames are not drawn: a software renderer needs seconds for each one, which
was most of the time these tests took. drawing_smoke.py checks the picture.
"""

import os
import sys
import time
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

URL = os.environ.get("TOY_SOLDIER_URL", "http://127.0.0.1:8080/")
MAPS = ("rolling_hills", "alpine_peaks", "desert_dunes", "lagoon_islands")
ENGINE = "window.__TOY_SOLDIER_ENGINE__"
CHROMIUM_ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]

# Runs before the page's own scripts. The real render call also brings the scene's
# positions up to date, which aiming and cameras rely on, so that part stays.
SKIP_DRAWING = """
  Object.defineProperty(window, '__TOY_SOLDIER_ENGINE__', {
    get() { return this._engine; },
    set(engine) {
      this._engine = engine;
      engine.renderer.render = (scene, camera) => {
        if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
        if (!camera.parent && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
      };
    },
  });
"""


def launch(playwright, extra_args=()):
    return playwright.chromium.launch(args=[*CHROMIUM_ARGS, *extra_args],
                                      executable_path=os.environ.get("TOY_SOLDIER_CHROMIUM") or None)


def run_section(playwright, section, viewport, draw=False):
    errors = []
    browser = launch(playwright)
    try:
        page = browser.new_page(viewport=viewport)
        # Generous, because several sections share a small test machine.
        page.set_default_timeout(45_000)
        expect.set_options(timeout=45_000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)

        def allow_local(route):
            if urlsplit(route.request.url).netloc == urlsplit(URL).netloc:
                route.continue_()
            else:
                errors.append("Unexpected external asset request: " + route.request.url)
                route.abort()

        page.route("**/*", allow_local)
        if not draw:
            page.add_init_script(SKIP_DRAWING)
        page.goto(URL)
        try:
            section(page)
        except Exception as error:
            # An error inside the game usually explains the failure, so show both.
            raise AssertionError("\n".join([str(error), *errors])) from error
        assert not errors, "\n".join(errors)
    finally:
        browser.close()


def run_suite(sections, viewport, draw=False):
    """Run the sections named on the command line, or all of them."""
    names = sys.argv[1:] or list(sections)
    if unknown := [name for name in names if name not in sections]:
        raise SystemExit(f"Unknown section {', '.join(unknown)}. Choose from: {', '.join(sections)}")
    with sync_playwright() as playwright:
        for name in names:
            started = time.monotonic()
            run_section(playwright, sections[name], viewport, draw)
            print(f"PASS {name} without browser errors or outside requests ({time.monotonic() - started:.0f} s)", flush=True)
