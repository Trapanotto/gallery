"""Smoke-test a published release, allowing for GitHub Pages cache propagation."""
import os
import time

from playwright.sync_api import expect, sync_playwright

url = os.environ["GALLERY_URL"].rstrip("/") + "/"
revision = os.environ["GALLERY_REVISION"]
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        channel=os.getenv("BROWSER_CHANNEL"), args=["--enable-unsafe-swiftshader"]
    )
    page = browser.new_page(viewport={"width": 800, "height": 540}, device_scale_factor=0.5)
    for attempt in range(15):
        response = page.request.get(url, fail_on_status_code=False)
        if response.ok and f'name="gallery-revision" content="{revision}"' in response.text():
            break
        if attempt == 14:
            raise RuntimeError(f"{revision} unavailable at {url} (HTTP {response.status})")
        time.sleep(8)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url + "?mode=2d&work=0-0&lang=en", wait_until="domcontentloaded")
    expect(page.locator(".kh-lb-caption h2")).to_have_text("Stairway of Ice", timeout=30000)
    page.wait_for_function("document.querySelector('.kh-lb-stage img')?.naturalWidth > 0")
    page.goto(url, wait_until="domcontentloaded")
    expect(page.locator('meta[name="gallery-revision"]')).to_have_attribute("content", revision)
    page.locator(".kh-enter-btn").click(timeout=240000)
    page.wait_for_function("""() => {
        const stats = window.__MUSEUM_DEBUG__?.getStats();
        return stats?.entered && stats.triangles > 0 && stats.loadedArt.total === 200;
    }""", timeout=60000)
    assert not errors, errors
    print(f"PASS {url} {revision} – 2D deep link, image and 3D entry")
    browser.close()
