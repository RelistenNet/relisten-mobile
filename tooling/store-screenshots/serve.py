"""Review screenshots and export the edited set on this Mac. A preview never replaces approved files."""

import json
import secrets
import shutil
import subprocess
import tempfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import BoundedSemaphore
from urllib.parse import urlsplit

from gallery import export, render
from store_plan import (
    ARCHIVE_PREFIX,
    DEVICES,
    PUBLIC,
    TOOLS,
    apply_edits,
    load_plan,
    variants,
)

PREFIX = "/" + secrets.token_urlsafe(24) + "/"
RENDER_SLOTS = BoundedSemaphore(2)
REVISION = PUBLIC / ".revision"


def draft_download(request, stage):
    # Use filenames and image sources only from the approved plan on the Mac.
    # A browser can change captions, placement, order and which alternative to use.
    platform = request["platform"]
    if platform not in DEVICES:
        raise ValueError("Choose a device.")
    groups = apply_edits(load_plan(), request["plan"])
    key = request.get("preview")
    if key is None:
        name = DEVICES[platform]["name"]
        render(groups, stage, platforms=[platform])
        export(groups, stage, {name: [platform]})
        return stage / f"{ARCHIVE_PREFIX}-{name}.zip"
    if key not in {v["id"] for v, systems in variants(groups) if platform in systems}:
        raise ValueError("Unknown capture.")
    render(groups, stage, platforms=[platform], preview=key)
    return stage / f"{platform}-{key}.jpg"


class Gallery(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC), **kwargs)

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
            "frame-ancestors 'none'; base-uri 'none'",
        )
        super().end_headers()

    def local_path(self):
        path = urlsplit(self.path).path
        if not secrets.compare_digest(path[: len(PREFIX)].encode(), PREFIX.encode()):
            return None
        return path[len(PREFIX) :] or "index.html"

    def send_head(self):
        name = self.local_path()
        if not name or Path(name).name != name or name.startswith("."):
            return self.send_error(404)
        file = (
            TOOLS / "review"
            if name in {"index.html", "store.js", "store.css"}
            else PUBLIC
        ) / name
        if file.is_symlink() or not file.is_file():
            return self.send_error(404)
        # Open the exact name we validated. Never unquote a second path or serve
        # directory listings, even when the requested name contains a percent.
        stream = file.open("rb")
        self.send_response(200)
        self.send_header("Content-Type", self.guess_type(str(file)))
        self.send_header("Content-Length", str(stream.seek(0, 2)))
        stream.seek(0)
        self.end_headers()
        return stream

    def do_POST(self):
        if (
            self.local_path() != "preview"
            or self.headers.get_content_type() != "application/json"
        ):
            return self.send_error(404)
        size = self.headers.get("Content-Length", "")
        if not size.isdecimal() or len(size) > 6 or not 0 < int(size) <= 65536:
            return self.send_error(413)
        with tempfile.TemporaryDirectory() as tmp:
            try:
                request = json.loads(self.rfile.read(int(size)))
                with RENDER_SLOTS:
                    # A CLI render can replace the gallery while a tab is open
                    # or while the renderer is reading the source images.
                    if request["version"] != REVISION.read_text():
                        return self.send_error(409)
                    file = draft_download(request, Path(tmp))
                    if request["version"] != REVISION.read_text():
                        return self.send_error(409)
            except (TypeError, AttributeError, KeyError, ValueError, RecursionError):
                return self.send_error(400)
            except subprocess.CalledProcessError:
                return self.send_error(422)
            except (OSError, subprocess.TimeoutExpired):
                return self.send_error(503)
            if not file.is_file():
                return self.send_error(503)
            self.send_response(200)
            self.send_header("Content-Type", self.guess_type(str(file)))
            self.send_header("Content-Length", str(file.stat().st_size))
            if file.suffix == ".zip":
                self.send_header(
                    "Content-Disposition", f'attachment; filename="{file.name}"'
                )
            self.end_headers()
            try:
                with file.open("rb") as stream:
                    shutil.copyfileobj(stream, self.wfile)
            except (BrokenPipeError, ConnectionResetError):
                pass  # The reader has moved on to a different draft.


if __name__ == "__main__":
    if not REVISION.is_file():
        raise SystemExit("Run yarn store:render with reviewed captures first.")
    with ThreadingHTTPServer(("127.0.0.1", 7919), Gallery) as server:
        print(f"Open http://127.0.0.1:{server.server_port}{PREFIX}#store", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
