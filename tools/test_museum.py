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
    direct = page.get_by_role("link", name="Sammlung in 2D öffnen")
    expect(direct).to_be_visible()
    with page.context.browser.new_page() as gallery:
        gallery.goto(direct.get_attribute("href"), wait_until="domcontentloaded")
        expect(gallery.locator(".kh-collection a")).to_have_count(200)
        assert gallery.locator("canvas").count() == 0
        assert gallery.evaluate(r"""() => !performance.getEntriesByType('resource')
            .some(r => /\/assets\/three-|\.glb$/.test(r.name))""")
        assert "mode=2d" not in gallery.get_by_role("link", name="Zur 3D-Kunsthalle").get_attribute("href")
        gallery.locator(".kh-search-input").fill("Gletscherspalte")
        expect(gallery.locator(".kh-collection a")).to_have_count(1)
        gallery.locator(".kh-collection article button").first.click()
        expect(gallery.locator(".kh-work-info p")).to_contain_text("Gletscherspalte")
        gallery.get_by_role("dialog").get_by_role("button", name=re.compile("Favorit")).click()
        gallery.get_by_role("dialog").get_by_role("button", name="English").click()
        expect(gallery.locator(".kh-work-info p")).to_contain_text("crevasse")
        gallery.reload(wait_until="domcontentloaded")
        expect(gallery.locator(".kh-lb-caption h2")).to_have_text("Stairway of Ice")
        expect(gallery.get_by_role("link", name="Visit in 3D")).to_have_attribute("href", re.compile(r"work=0-0&lang=en"))
        gallery.keyboard.press("Escape")
        gallery.get_by_role("button", name=re.compile("Favourites")).click()
        expect(gallery.locator(".kh-collection a")).to_have_count(1)
        gallery.get_by_role("button", name="Reset filters").click()
        gallery.get_by_role("combobox", name="Themed tours").select_option("zeit")
        expect(gallery.locator(".kh-collection a")).to_have_count(6)
        gallery.locator(".kh-collection article button").first.click()
        expect(gallery.locator(".kh-lb-caption h2")).to_have_text("The Melting Hourglass")
        gallery.keyboard.press("ArrowRight")
        expect(gallery.locator(".kh-lb-caption h2")).to_have_text("Pendulum Dandelions")
    print("PASS: direct collection, bilingual notes, saved works, deep links and tour order")
    assert stats(page)["sceneFrames"] == 0
    assert stats(page)["drawCalls"] > 0
    print("PASS: real first frame and no continuous drawing behind the cover")
    entry.focus()
    page.keyboard.press("Space")
    page.wait_for_function("window.__MUSEUM_DEBUG__.getStats().entered")
    assert stats(page)["loadedArt"]["total"] == 200
    page.evaluate("document.exitPointerLock()")
    page.wait_for_function("!document.pointerLockElement")
    # Switch via the toolbar and verify that subsequent frames still render.
    if stats(page)["quality"] != "standard":
        page.evaluate("window.__MUSEUM_DEBUG__.setQuality('standard')")
    page.wait_for_function("""() => {
        const effects = window.__MUSEUM_DEBUG__.getAAAPipelineStats();
        return effects.smaaEnabled && effects.gtaoEnabled;
    }""")
    quality = page.get_by_title(re.compile("Grafikqualität"))
    quality.click()
    expect(quality).to_have_text("Mobil")
    page.wait_for_function("""() => {
        const s = window.__MUSEUM_DEBUG__.getStats();
        return s.quality === 'mobile' && s.triangles > 0 && s.drawCalls > 0;
    }""")
    effects = page.evaluate("window.__MUSEUM_DEBUG__.getAAAPipelineStats()")
    assert not effects["smaaEnabled"] and not effects["gtaoEnabled"]
    print("PASS: entry and live quality switch including desktop SMAA and GTAO")
    if "/gallery/" in page.url:
        # The first model and the parser should be requested together after startup.
        page.wait_for_function("""() => performance.getEntriesByType('resource').some(
            r => r.name.includes('/assets/glb-parser-'))""")
        assert page.evaluate("""() => {
            const startup = performance.getEntriesByName('gallery:startup')[0];
            const parsers = performance.getEntriesByType('resource').filter(
                r => r.name.includes('/assets/glb-parser-'));
            return parsers.length === 1 && parsers[0].startTime >= startup.startTime + startup.duration - 1;
        }""")
        print("PASS: GLB parser and decoder deferred until after 3D startup")
    audio = page.get_by_title("Raumakustik an/aus (V)")
    assert not page.evaluate("performance.getEntriesByType('resource').some(r => r.name.endsWith('.mp3'))")
    audio.focus()
    page.keyboard.press("Space")
    expect(audio).to_have_attribute("aria-pressed", "true")
    page.wait_for_function("window.startedLoops === 3")
    page.keyboard.press("Enter")
    expect(audio).to_have_attribute("aria-pressed", "false")
    page.keyboard.press("Enter")
    expect(audio).to_have_attribute("aria-pressed", "true")
    files = sorted(f.name for f in (Path(__file__).resolve().parents[1] / "public/audio").glob("*.mp3"))
    assert len(files) == 28
    page.evaluate("""async files => {
        const ctx = new AudioContext();
        try {
            for (const file of files) {
                const response = await fetch(new URL('audio/' + file, location.href));
                if (!response.ok) throw Error(file);
                const clip = await ctx.decodeAudioData(await response.arrayBuffer());
                if (!(clip.duration > 0)) throw Error(file);
            }
        } finally { await ctx.close(); }
    }""", files)
    assert page.evaluate("window.startedLoops") == 3
    page.keyboard.press("Enter")
    expect(audio).to_have_attribute("aria-pressed", "false")
    print("PASS: audio opt-in, 3 unique loop starts and 28 decodable clips")
    search = page.get_by_title("Werke suchen & hinspringen (K)")
    search.focus()
    page.keyboard.press("Enter")
    dialog = page.get_by_role("dialog", name="Werkesuche")
    field = dialog.get_by_role("textbox")
    expect(field).to_be_focused()
    paused = stats(page)["sceneFrames"]
    page.evaluate("""async () => {
        for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
    }""")
    assert stats(page)["sceneFrames"] == paused
    expect(dialog.locator(".kh-search-item")).to_have_count(200)
    dialog.get_by_role("combobox", name="Saal").select_option("0")
    expect(dialog.locator(".kh-search-item")).to_have_count(10)
    dialog.get_by_role("combobox", name="Etage").select_option("1")
    expect(dialog.locator(".kh-search-item")).to_have_count(100)
    dialog.get_by_role("button", name="Filter zurücksetzen").click()
    field.fill("keinTreffer123xyz")
    expect(dialog.get_by_role("status")).to_contain_text("Keine Treffer")
    field.fill("")
    page.keyboard.press("Tab")
    assert dialog.evaluate("d => d.contains(document.activeElement)")
    page.keyboard.press("Escape")
    expect(search).to_be_focused()
    page.wait_for_function("n => window.__MUSEUM_DEBUG__.getStats().sceneFrames > n", arg=paused)
    print("PASS: 3D rendering pauses during search and resumes on close")
    page.keyboard.press("m")
    expect(page.get_by_role("dialog", name="Grundriss")).to_be_visible()
    page.keyboard.press("Escape")
    expect(search).to_be_focused()
    print("PASS: Space, Enter, modal focus, Tab, Escape and 200 results")
    for wing in ("Helvetia", "Oneiric"):
        page.keyboard.press("k")
        expect(page.locator(".kh-search-input")).to_have_value("")
        page.get_by_role(
            "button", name=re.compile(wing + r" \(100\)", re.IGNORECASE)
        ).click()
        expect(page.locator(".kh-search-item")).to_have_count(100)
        item = page.locator(".kh-search-item").last
        title = item.locator("strong").inner_text()
        item.click()
        expect(page.locator(".kh-art-prompt strong")).to_have_text(title, timeout=90000)
        assert stats(page)["zone"]["wing"] == wing.lower(), stats(page)
        page.keyboard.press("e")
        expect(page.locator(".kh-lb-caption h2")).to_have_text(title)
        expect(page.get_by_role("dialog", name="Werkansicht")).to_be_visible()
        expect(page.locator(".kh-lb-close")).to_be_focused()
        assert len(page.locator(".kh-work-info p").first.inner_text()) > 25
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


def recovery(page):
    place(page, [0, 0, 19], [1, 1.74, 18])
    page.evaluate("""() => {
        const gl = document.querySelector('.kh-viewport canvas').getContext('webgl2');
        gl.getExtension('WEBGL_lose_context').loseContext();
    }""")
    expect(page.get_by_role("alert")).to_contain_text("wiederhergestellt", timeout=30000)
    page.get_by_role("button", name=re.compile("Sammlung in 2D", re.I)).click()
    expect(page.locator(".kh-collection a")).to_have_count(200)
    print("PASS: lost WebGL context offers the complete collection")
    page.get_by_role("button", name=re.compile("Erneut versuchen", re.I)).click()
    page.get_by_role("button", name=re.compile("Kunsthalle betreten", re.I)).click(timeout=300000)
    page.wait_for_function("window.__MUSEUM_DEBUG__.getStats().entered")
    recovered = stats(page)
    assert recovered["pos"] == [0, 0, 19] and abs(recovered["yaw"] + 0.785) < 0.01, recovered
    assert abs(recovered["pitch"]) < 0.01, recovered
    print("PASS: walking position and view restored after retry")


expect.set_options(timeout=60000)

with sync_playwright() as p:
    browser = p.chromium.launch(
        channel=os.getenv("BROWSER_CHANNEL"), args=["--enable-unsafe-swiftshader"]
    )
    page = browser.new_page(
        viewport={"width": 1024, "height": 640}, device_scale_factor=0.25
    )
    page.add_init_script("""{
        window.startedLoops = 0;
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function(...args) {
            const result = start.apply(this, args);
            if (this.loop) window.startedLoops++;
            return result;
        };
    }""")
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
        recovery(page)
        assert not errors, errors
    except Exception:
        print("Browser errors:", errors)
        print(page.evaluate("window.__MUSEUM_DEBUG__?.getStats()"))
        raise
    finally:
        browser.close()
