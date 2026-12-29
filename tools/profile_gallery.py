"""Measure a cold local VPS build, entry and a repeatable sightseeing route."""

import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_request(self, code="-", size="-"):
        if isinstance(code, int) and code >= 400:
            super().log_request(code, size)


def profile(browser, url, device, name):
    page = browser.new_page(**device)
    if name == "laptop":
        page.add_init_script("""{
            Object.defineProperty(navigator, 'hardwareConcurrency', {get: () => 4});
            Object.defineProperty(navigator, 'deviceMemory', {get: () => 4});
        }""")
    page.set_default_timeout(300000)
    errors = []
    page.on(
        "response",
        lambda r: (
            errors.append(f"{r.status} {r.url}")
            if r.url.startswith(url) and r.status >= 400
            else None
        ),
    )
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script("""{
        performance.setResourceTimingBufferSize(2000);
        const observer = new MutationObserver(() => {
            if (!document.querySelector('.kh-enter-btn')) return;
            observer.disconnect();
            window.entryTime = performance.now();
        });
        observer.observe(document,{childList:true, subtree:true});
    }""")
    page.goto(url, wait_until="domcontentloaded")
    page.wait_for_function("window.entryTime > 0")
    data = page.evaluate("""async () => {
        const debug = window.__MUSEUM_DEBUG__;
        const initial = debug.getStats();
        const sizes = until => {
            const bytes = {};
            for (const e of performance.getEntriesByType('resource')) {
                const u = new URL(e.name);
                if (u.origin !== location.origin || e.responseEnd > until) continue;
                const group = u.pathname.split('/')[1];
                bytes[group] = (bytes[group] || 0) + e.encodedBodySize;
            }
            return {total: Object.values(bytes).reduce((a,b)=>a+b,0), ...bytes};
        };
        const entry = sizes(window.entryTime);
        const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
        await delay(Math.max(0, window.entryTime + 3000 - performance.now()));
        const welcome = sizes(window.entryTime + 3000);
        document.querySelector('.kh-enter-btn').click();
        const route = {};
        for (const [label,pos,look] of [
            ['entrance',null,null], ['courtyard',[-26,0,-6],[-36,1.7,-6]],
            ['terrace',[0,0,-43],[0,1,-70]], ['plaza',[0,-0.6,30],[-10,1,43]]
        ]) {
            const transition = performance.now();
            if (pos) debug.setPlayer(pos,look);
            let last = transition, worst = 0;
            do {
                await new Promise(requestAnimationFrame);
                const now = performance.now();
                worst = Math.max(worst, now - last);
                last = now;
            } while (last - transition < 600);
            const frames = [];
            const start = performance.now();
            let prev = start;
            do {
                await new Promise(requestAnimationFrame);
                const now = performance.now();
                frames.push(now-prev);
                prev = now;
            } while (prev-start < 2500);
            const {drawCalls,triangles,quality} = debug.getStats();
            frames.sort((a,b)=>a-b);
            const canvas = document.querySelector('.kh-viewport canvas');
            route[label] = {transitionMaxMs: Math.round(worst), pixels: canvas.width*canvas.height,
                fps:+(1000*frames.length/(prev-start)).toFixed(1),
                p95ms: Math.round(frames[Math.floor(frames.length*.95)]), drawCalls,triangles,quality};
        }
        const models = performance.getEntriesByType('resource')
            .map(e => new URL(e.name).pathname).filter(path => path.endsWith('.glb'));
        return {models, entryMs: Math.round(window.entryTime), loadMs:initial.loadMs,
            entry, welcome, route, end:sizes(Infinity), marks:performance.getEntriesByType('measure')
            .filter(e=>e.name.startsWith('gallery:')).map(e=>[e.name,Math.round(e.duration)])};
    }""")
    page.close()
    for name in [
        "rock_moss_set_01",
        "calathea_orbifolia_01",
        "shrub_02",
        "bronze_whale_statue",
    ]:
        if not any(path.endswith("/" + name + ".glb") for path in data["models"]):
            errors.append("Missing model on route: " + name)
    if errors:
        raise RuntimeError(errors)
    return data


root = Path(
    os.getenv("GALLERY_BUILD", Path(__file__).resolve().parents[1] / "dist-vps")
)
if not (root / "index.html").exists():
    raise SystemExit("Run pnpm build:vps first")
with (
    ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(Quiet, directory=str(root))
    ) as server,
    sync_playwright() as p,
):
    Thread(target=server.serve_forever, daemon=True).start()
    browser = p.chromium.launch(
        channel=os.getenv("BROWSER_CHANNEL"), args=["--enable-unsafe-swiftshader"]
    )
    for name, device in [
        ("mobile", p.devices["Pixel 7"]),
        ("iphone", p.devices["iPhone 13"]),
        ("laptop", {"viewport": {"width": 1366, "height": 768}, "device_scale_factor": 1.5}),
        ("desktop", {"viewport": {"width": 1280, "height": 720}}),
    ]:
        if os.getenv("GALLERY_PROFILE", name) != name:
            continue
        result = profile(browser, f"http://127.0.0.1:{server.server_port}/", device, name)
        print(json.dumps({"device": name, **result}), flush=True)
    browser.close()
    server.shutdown()
