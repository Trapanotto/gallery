"""Serve the production Pages build at its real base path for both Playwright tests."""

import os
import subprocess
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread


class Handler(SimpleHTTPRequestHandler):
    def log_request(self, code="-", size="-"):
        if isinstance(code, int) and code >= 400:
            super().log_request(code, size)


root = Path(__file__).resolve().parents[1]
build = root / "dist-pages"
if not (build / "index.html").is_file():
    sys.exit("Run pnpm build:pages before the browser tests.")

with TemporaryDirectory() as directory:
    Path(directory, "gallery").symlink_to(build, target_is_directory=True)
    handler = partial(Handler, directory=directory)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/gallery/"
        try:
            for script in ("test_museum.py", "test_android_sticks.py"):
                print(f"Running {script} on {url}", flush=True)
                subprocess.run(
                    [sys.executable, "-u", root / "tools" / script],
                    env={**os.environ, "GALLERY_URL": url},
                    check=True,
                )
        finally:
            server.shutdown()
