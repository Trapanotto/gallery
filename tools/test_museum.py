"""Browser regressions for the 3D exhibition, the outdoor route and player controls."""

import os
import re
from pathlib import Path

from entry_budget import check_entry_budget
from playwright.sync_api import expect, sync_playwright


def stats(page):
    return page.evaluate("window.__MUSEUM_DEBUG__.getStats()")


def place(page, pos, target):
    page.evaluate("([p, t]) => window.__MUSEUM_DEBUG__.setPlayer(p, t)", [pos, target])


def move(page, *segments):
    # Keep key transitions and the simulation in one browser task. Even SwiftShader
    # can then cover long routes without rendering thousands of intermediate frames.
    return page.evaluate(
        """segments => {
        const museum = window.__MUSEUM_DEBUG__;
        const key = (type, key) => window.dispatchEvent(new KeyboardEvent(type, {key}));
        return segments.map(([keys, frames]) => {
            for (const k of keys) key('keydown', k);
            try {
                for (let i = 0; i < frames; ++i) museum.stepPlayer();
                return museum.getStats();
            } finally {
                for (const k of keys) key('keyup', k);
            }
        });
    }""",
        segments,
    )


def exhibition(page):
    entry = page.get_by_role(
        "button", name=re.compile("Kunsthalle betreten", re.IGNORECASE)
    )
    entry.wait_for(timeout=300000)
    check_entry_budget(page)
    entry.click(timeout=300000)
    page.wait_for_function("window.__MUSEUM_DEBUG__.getStats().entered")
    assert stats(page)["loadedArt"]["total"] == 200
    page.evaluate("document.exitPointerLock()")
    page.wait_for_function("!document.pointerLockElement")
    # Switch via the toolbar and verify that subsequent frames still render.
    if stats(page)["quality"] != "standard":
        page.evaluate("window.__MUSEUM_DEBUG__.setQuality('standard')")
    quality = page.get_by_title(re.compile("Grafikqualität"))
    quality.click()
    expect(quality).to_have_text("Mobil")
    page.wait_for_function("""() => {
        const s = window.__MUSEUM_DEBUG__.getStats();
        return s.quality === 'mobile' && s.triangles > 0 && s.drawCalls > 0;
    }""")
    print("PASS: entry and live quality switch")
    for wing in ("Helvetia", "Oneiric"):
        page.keyboard.press("k")
        expect(page.locator(".kh-search-input")).to_have_value("")
        page.get_by_role(
            "button", name=re.compile(wing + r" \(100\)", re.IGNORECASE)
        ).click()
        item = page.locator(".kh-search-item").first
        title = item.locator("strong").inner_text()
        item.click()
        expect(page.locator(".kh-art-prompt strong")).to_have_text(title, timeout=90000)
        assert stats(page)["zone"]["wing"] == wing.lower(), stats(page)
        page.keyboard.press("e")
        expect(page.locator(".kh-lb-caption h2")).to_have_text(title)
        page.wait_for_function("""() => {
            const image = document.querySelector('.kh-lb-stage img');
            return image?.naturalWidth > 0 && !image.dataset.fallback;
        }""")
        page.keyboard.press("Escape")
        expect(page.locator(".kh-lb-stage")).to_have_count(0)
        print("PASS: search, visit, inspect and close", wing, title)


def outdoors(page):
    place(page, [0, -1.05, 52], [0, 0.69, 51])
    page.evaluate(Path(__file__).with_name("museum_route.js").read_text())
    print("PASS: complete exterior circuit")

    place(page, [2, -0.85, -56], [2, 0.89, -57])
    dive, swim, approach, climb, dry = move(
        page, (" d", 95), ("d", 18), ("a", 120), (" a", 26), ("", 60)
    )
    assert dive["zone"]["id"] == "lake" and dive["pos"][1] == -2.96, dive
    assert swim["pos"][0] > dive["pos"][0] + 0.5, swim
    assert approach["pos"][1] == -2.96, approach
    assert climb["pos"][1] > -1 and dry["pos"][1] == -0.85, dry
    assert dry["zone"]["id"] == "terrace"
    print("PASS: jump, swim and climb back onto the pier")

    place(page, [-1.6, -0.85, -59.2], [-3.7, -1.11, -59.2])
    expect(page.locator(".kh-art-prompt strong")).to_have_text(
        "Holz-Ruderboot", timeout=90000
    )
    page.keyboard.press("e")
    expect(page.locator(".kh-boat-hint")).to_contain_text("Ruderboot")
    boarded, rowing = move(page, ("", 1), ("w", 35))
    assert abs(boarded["pitch"]) < 0.01 and boarded["pos"][1] == -1.1, boarded
    assert rowing["pos"][2] < boarded["pos"][2] - 0.1, rowing
    page.keyboard.press("e")
    expect(page.locator(".kh-boat-hint")).to_have_count(0)
    assert stats(page)["pos"] == [-1.6, -0.85, -59.2], stats(page)
    print("PASS: board, row and disembark")

    place(page, [0, 0, 21], [0, 1.74, 20])
    page.keyboard.press("f")
    expect(page.locator(".kh-boat-hint")).to_contain_text("Flugmodus")
    up, down = move(page, (" ", 14), ("c", 14))
    assert up["flying"] and up["pos"][1] > 1.4 and down["pos"][1] < up["pos"][1], [
        up,
        down,
    ]
    page.keyboard.press("f")
    expect(page.locator(".kh-boat-hint")).to_have_count(0)
    landed = move(page, ("", 90))[0]  # Landing continues under gravity.
    assert not landed["flying"] and landed["pos"] == [0, 0, 21], landed
    assert move(page, ("w", 12))[0]["pos"][2] < 20.5
    print("PASS: takeoff, ascent, descent, landing and walking")


expect.set_options(timeout=60000)

with sync_playwright() as p:
    browser = p.chromium.launch(
        channel=os.getenv("BROWSER_CHANNEL"), args=["--enable-unsafe-swiftshader"]
    )
    page = browser.new_page(
        viewport={"width": 1024, "height": 640}, device_scale_factor=0.25
    )
    errors = []
    page.on("console", lambda m: print(m.text[:200]) if m.type == "error" else None)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(120000)
    try:
        page.goto(
            os.getenv("GALLERY_URL", "http://127.0.0.1:4173/"),
            wait_until="domcontentloaded",
        )
        exhibition(page)
        outdoors(page)
        assert not errors, errors
    except Exception:
        print("Browser errors:", errors)
        print(page.evaluate("window.__MUSEUM_DEBUG__?.getStats()"))
        raise
    finally:
        browser.close()
