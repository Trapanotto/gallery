"""Cold startup with gzip, 4 Mbit/s download and 100 ms latency.

Defaults to Pixel 7. GALLERY_DEVICE=laptop reports four logical cores at 1280x720.
This simulates device selection, not CPU or GPU speed."""
import gzip
import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_request(self, *args):
        pass

    def do_GET(self):
        file = Path(self.translate_path(self.path))
        if file.is_dir():
            file = file / "index.html"
        if file.is_file() and file.suffix in (".html", ".css", ".js", ".json"):
            data = gzip.compress(file.read_bytes(), compresslevel=6)
            self.send_response(200)
            self.send_header("Content-Type", self.guess_type(str(file)))
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        else:
            super().do_GET()


root = Path(os.getenv("GALLERY_BUILD", "dist-vps"))
assert (root / "index.html").is_file()
with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(root))) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = p.chromium.launch(channel=os.getenv("BROWSER_CHANNEL"), args=["--enable-unsafe-swiftshader"])
    laptop = os.getenv("GALLERY_DEVICE") == "laptop"
    page = browser.new_page(viewport={"width": 1280, "height": 720}) if laptop else browser.new_page(**p.devices["Pixel 7"])
    session = page.context.new_cdp_session(page)
    if laptop:
        session.send("Emulation.setHardwareConcurrencyOverride", {"hardwareConcurrency": 4})
    session.send("Network.enable")
    session.send("Network.emulateNetworkConditions", {
        "offline": False, "latency": 100, "downloadThroughput": 500000, "uploadThroughput": 125000,
    })
    page.add_init_script("""{
        performance.setResourceTimingBufferSize(2000);
        const gl = WebGL2RenderingContext.prototype;
        const counts = {linkProgram: 0, getProgramParameter: 0};
        for (const name of Object.keys(counts)) {
            const original = gl[name];
            gl[name] = function(...args) {
                counts[name]++;
                return original.apply(this, args);
            };
        }
        const observer = new MutationObserver(() => {
            if (!document.querySelector('#root:not([inert]) .kh-welcome .kh-enter-btn')) return;
            observer.disconnect();
            window.ready3D = performance.now();
            window.startupGL = {...counts};
        });
        observer.observe(document, {childList:true, subtree:true, attributeFilter:['inert']});
    }""")
    page.goto(f"http://127.0.0.1:{server.server_port}/", wait_until="commit")
    page.wait_for_function("window.ready3D > 0", timeout=180000)
    result = page.evaluate("""() => {
        const resources = performance.getEntriesByType('resource').filter(r =>
            r.name.startsWith(location.origin + '/') && r.responseEnd <= ready3D);
        const bytes = t => resources.filter(r => r.responseEnd <= t).reduce((n,r) => n+r.encodedBodySize,
            performance.getEntriesByType('navigation')[0]?.encodedBodySize ?? 0);
        const preview = performance.getEntriesByName('gallery:preview')[0]?.startTime;
        return {previewMs: Math.round(preview) || null, previewBytes: preview ? bytes(preview) : null,
            ready3Dms: Math.round(ready3D), ready3DBytes: bytes(ready3D),
            webgl: window.startupGL, requests: resources.length, startup: performance.getEntriesByType('measure').map(m=>[m.name,Math.round(m.duration)])};
    }""")
    print(json.dumps(result), flush=True)
    browser.close()
    server.shutdown()
