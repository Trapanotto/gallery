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
    page.get_by_role("button", name=re.compile("Erneut versuchen", re.IGNORECASE)).tap()
    entry = page.get_by_role(
        "button", name=re.compile("Kunsthalle betreten", re.IGNORECASE)
    )
    entry.wait_for(timeout=300000)
    check_entry_budget(page)
    entry.tap(timeout=300000)
    page.locator(".analog-stick").nth(1).wait_for()
    print("PASS: WebGL fallback, 200 works, full image, retry and entry", flush=True)
    assert page.evaluate("document.pointerLockElement === null")
    # Pause expensive software 3D rendering; real browser touch dispatch and React remain active.
    page.evaluate("window.requestAnimationFrame=()=>0")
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
