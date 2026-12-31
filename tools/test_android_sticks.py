import json
import os
import re

from entry_budget import check_entry_budget
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(
        headless=True,
        channel=os.getenv("BROWSER_CHANNEL"),
        args=["--enable-unsafe-swiftshader"],
    )
    context = browser.new_context(
        **{**p.devices["Pixel 7"], "device_scale_factor": 0.5}
    )
    page = context.new_page()
    page.set_default_timeout(90000)
    url = os.getenv("GALLERY_URL", "http://127.0.0.1:4173/")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    # The preview must work before the app bundle executes, including under /gallery/.
    with context.new_page() as preview:
        preview.route("**/assets/*.js", lambda route: route.abort())
        preview.goto(url, wait_until="domcontentloaded")
        preview.wait_for_function("document.querySelector('#boot figure img')?.naturalWidth > 0")
        assert "mode=2d" in preview.locator("#boot small a").get_attribute("href")
        preview.locator("#language").tap()
        assert "lang=en" in preview.locator("#boot figure a").get_attribute("href")
        preview.locator("#language").tap()
        preview.unroute("**/assets/*.js")
        thumb_requests = []
        preview.on("request", lambda req: thumb_requests.append(req.url) if "-thumb." in req.url else None)
        preview.locator("#boot figure a").tap()
        preview.wait_for_function("document.querySelector('.kh-lb-stage img')?.naturalWidth > 0")
        assert preview.locator(".kh-lb-caption h2").inner_text() == "The Last Dip"
        assert not preview.locator("canvas").count()
        preview.locator(".kh-lb-nav.next").tap()
        preview.wait_for_function("""() => {
            const image = document.querySelector('.kh-lb-stage img');
            return image?.naturalWidth > 0 && image.src.endsWith('/art/5-9.webp');
        }""")
        assert not thumb_requests, thumb_requests
        preview.locator(".kh-lb-close").tap()
        preview.wait_for_function("document.querySelector('.kh-collection img')?.naturalWidth > 0")
        assert preview.locator(".kh-collection article").count() == 200
        assert thumb_requests
        print("PASS: mobile deep link and next work defer gallery thumbnails until close")
    # Block only the first load, so retry must recover into the real 3D scene.
    page.add_init_script("""{
      if (!sessionStorage.getItem('webgl-test')) {
        sessionStorage.setItem('webgl-test', 'done');
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
          return type.startsWith('webgl') ? null : getContext.call(this, type, ...args);
        };
      }
    }""")
    page.goto(url)
    page.get_by_role("alert").filter(has_text="WebGL 2").wait_for()
    assert page.get_by_role("progressbar").count() == 0
    page.get_by_role("button", name=re.compile("Sammlung in 2D", re.IGNORECASE)).tap()
    works = page.get_by_role("region", name="Sammlung").get_by_role("link")
    works.first.wait_for()
    assert works.count() == 200
    page.wait_for_function(
        "document.querySelector('.kh-collection img')?.naturalWidth > 0"
    )
    with page.expect_popup() as popup:
        works.first.tap()
    popup.value.wait_for_function("document.images[0]?.naturalWidth > 0")
    popup.value.close()
    # Retry should count the complete entry bundle, even after the 2D fallback.
    cdp = context.new_cdp_session(page)
    cdp.send("Network.enable")
    cdp.send("Network.setCacheDisabled", {"cacheDisabled": True})
    # Interrupt the first terrain fetch after the scene has started waiting for it.
    page.add_init_script("""{
      const original = window.fetch;
      window.heightAttempts = 0;
      const hold = new Promise(resolve => { window.releaseMountains = resolve; });
      window.fetch = async function(input, ...options) {
        if (String(input).endsWith('/landscape/height-entry.webp') && ++window.heightAttempts === 1) {
          await new Promise(resolve => setTimeout(resolve, 600));
          throw new TypeError('Failed to fetch');
        }
        if (String(input).endsWith('/tex/alps.webp')) window.requestedReflections = performance.now();
        if (String(input).endsWith('/landscape/height-delta.webp')) {
          window.requestedMountains = performance.now();
          await hold;
        }
        return original.call(this, input, ...options);
      };
    }""")
    page.get_by_role("button", name=re.compile("Erneut versuchen", re.IGNORECASE)).tap()
    entry = page.get_by_role(
        "button", name=re.compile("Kunsthalle betreten", re.IGNORECASE)
    )
    entry.wait_for(timeout=300000)
    assert page.evaluate("window.heightAttempts") == 2
    check_entry_budget(page)
    assert page.evaluate("window.__MUSEUM_DEBUG__.getStats().quality") == "mobile"
    effects = page.evaluate("window.__MUSEUM_DEBUG__.getAAAPipelineStats()")
    assert not effects["smaaEnabled"] and not effects["gtaoEnabled"]
    assert not page.evaluate("""performance.getEntriesByType('resource').some(
        r => r.name.includes('/assets/desktop-effects-'))""")
    assert page.evaluate("window.__MUSEUM_DEBUG__.getStats().sceneFrames") == 0
    entry.tap(timeout=300000)
    page.locator(".analog-stick").nth(1).wait_for()
    quality = page.get_by_role("combobox", name="Grafikqualität")
    assert quality.input_value() == "auto"
    quality.select_option("mobile")
    assert quality.input_value() == "mobile"
    quality.select_option("auto")
    assert quality.input_value() == "auto"
    page.wait_for_function("window.requestedMountains > 0")
    assert page.evaluate("""Math.min(window.requestedMountains, window.requestedReflections) > performance.getEntriesByName('gallery:startup')[0].startTime +
        performance.getEntriesByName('gallery:startup')[0].duration""")
    assert page.evaluate("window.__MUSEUM_DEBUG__.getStats().entered")
    print("PASS: WebGL fallback, 200 works, full image, retry and entry", flush=True)
    assert page.evaluate("document.pointerLockElement === null")

    sticks = page.locator(".analog-stick")
    boxes = [sticks.nth(i).bounding_box() for i in range(2)]
    print("boxes", json.dumps(boxes), flush=True)

    def touch(kind, points):
        cdp.send(
            "Input.dispatchTouchEvent",
            {
                "type": kind,
                "touchPoints": [
                    {"id": i, "x": x, "y": y, "radiusX": 5, "radiusY": 5}
                    for i, x, y in points
                ],
            },
        )
        page.wait_for_timeout(80)

    def pos(i):
        return (
            sticks.nth(i)
            .locator(".analog-thumb")
            .evaluate(
                "(e)=>{let m=new DOMMatrix(getComputedStyle(e).transform);return [m.m41,m.m42]}"
            )
        )

    page.get_by_title("Werke suchen & hinspringen (K)").tap()
    close = page.get_by_role("button", name="Suche schließen")
    close.wait_for()
    box = close.bounding_box()
    assert box["x"] >= 0 and box["x"] + box["width"] <= page.viewport_size["width"]
    close.tap()
    # Exercise the actual camera and player before freezing the expensive render loop.
    page.get_by_title("Rundgänge und Kamerafahrt (T)").tap()
    page.get_by_role("button", name=re.compile("zurücklehnen", re.I)).tap()
    page.wait_for_function("window.__MUSEUM_DEBUG__.getStats().touring")
    x, y = boxes[0]["x"] + boxes[0]["width"]/2, boxes[0]["y"] + boxes[0]["height"]/2
    touch("touchStart", [(0, x, y)])
    touch("touchMove", [(0, x, y - 30)])
    page.wait_for_function("!window.__MUSEUM_DEBUG__.getStats().touring")
    touch("touchEnd", [])
    page.evaluate("window.__MUSEUM_DEBUG__.setPlayer([0,0,21],[0,1.74,20])")
    bx, by = boxes[1]["x"] + boxes[1]["width"]/2, boxes[1]["y"] + boxes[1]["height"]/2
    touch("touchStart", [(0,x,y), (1,bx,by)])
    touch("touchMove", [(0,x,y-30), (1,bx+30,by)])
    page.wait_for_function("""() => {
        const s = window.__MUSEUM_DEBUG__.getStats();
        return s.pos[2] < 20.98 && Math.abs(s.yaw) > 0.01;
    }""")
    touch("touchEnd", [])
    before = page.evaluate("window.__MUSEUM_DEBUG__.getStats()")
    page.evaluate("window.releaseMountains()")
    page.wait_for_function("performance.getEntriesByName('gallery:terrain-refined').length === 1")
    page.wait_for_function("""() => performance.getEntriesByName('gallery:forest-ready').length &&
        window.__MUSEUM_DEBUG__.getAAAPipelineStats().hdriReady""")
    page.wait_for_function("n => window.__MUSEUM_DEBUG__.getStats().sceneFrames > n + 3", arg=before["sceneFrames"])
    after = page.evaluate("window.__MUSEUM_DEBUG__.getStats()")
    assert after["entered"] and after["pos"] == before["pos"]
    assert after["sceneFrames"] > before["sceneFrames"] + 3
    print("PASS: terrain, reflections and forest stream across frames without moving the visitor")
    page.evaluate("window.requestAnimationFrame=()=>0")
    page.evaluate("""() => {
        const d = window.__MUSEUM_DEBUG__, start = d.getStats();
        for (let i = 0; i < 10; i++) d.stepPlayer();
        const end = d.getStats();
        if (start.yaw !== end.yaw || start.pos.join() !== end.pos.join()) throw Error('Stick drift');
    }""")
    print("PASS: interrupt tour, move, turn and stop on release")
    # Keep real pointer capture but replay a fixed burst without CDP event coalescing.
    stick = sticks.first
    stick.evaluate("""el => {
        const measure = el.getBoundingClientRect.bind(el);
        el.reads = 0;
        el.getBoundingClientRect = () => { el.reads++; return measure(); };
        el.addEventListener('pointerdown', e => el.drag = e.pointerId, {once: true});
    }""")
    touch("touchStart", [(0, x, y)])
    reads = stick.evaluate("""(el, [x,y]) => {
        for (let i = 1; i <= 60; ++i) {
            el.dispatchEvent(new PointerEvent('pointermove', {
                pointerId: el.drag, pointerType: 'touch', bubbles: true, cancelable: true,
                clientX: x + i/2, clientY: y
            }));
        }
        return el.reads;
    }""", [x, y])
    print("Stick bounds reads for press and 60 moves:", reads, flush=True)
    assert abs(pos(0)[0] - 30) < 0.1
    assert reads == 1
    # A layout change during the gesture must invalidate the cached centre.
    stick.evaluate("""el => {
        el.style.transform = 'translateX(12px)';
        window.dispatchEvent(new Event('resize'));
    }""")
    touch("touchMove", [(0, x + 32, y)])
    assert abs(pos(0)[0] - 20) < 0.1, pos(0)
    touch("touchEnd", [])
    stick.evaluate("""el => {
        el.style.transform = '';
        delete el.getBoundingClientRect;
    }""")
    assert pos(0) == [0, 0]
    results = []
    for i, b in enumerate(boxes):
        x = b["x"] + b["width"] / 2
        y = b["y"] + b["height"] / 2
        for name, dx, dy in [
            ("up", 0, -30),
            ("down", 0, 30),
            ("left", -30, 0),
            ("right", 30, 0),
            ("below rim", 0, 70),
        ]:
            touch("touchStart", [(i, x, y)])
            touch("touchMove", [(i, x + dx, y + dy)])
            value = pos(i)
            results.append([i, name, value])
            assert (value[0] * dx + value[1] * dy) > 0, (i, name, value)
            touch("touchEnd", [])
            assert pos(i) == [0, 0], pos(i)
    centers = [
        (i, b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
        for i, b in enumerate(boxes)
    ]
    touch("touchStart", centers)
    touch("touchMove", [(i, x, y + 30) for i, x, y in centers])
    assert all(pos(i)[1] > 0 for i in range(2))
    touch("touchEnd", [(0, centers[0][1], centers[0][2] + 30)])
    print("partial release", pos(0), pos(1), flush=True)
    assert pos(0) == [0, 0] and pos(1)[1] > 0
    touch("touchCancel", [])
    assert all(pos(i) == [0, 0] for i in range(2))
    assert not errors, errors
    print(json.dumps(results), flush=True)
    print("PASS: directions, lower rim, two fingers, independent release, cancel")
    browser.close()
