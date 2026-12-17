"""Authenticated loopback-only Py-Feat endpoint for the research extension."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import argparse
import json
import re
import secrets
import threading
from pyfeat_backend import PyFeatBackend

HOST = "127.0.0.1"
PORT = 8765
MAX_BYTES = 4 * 1024 * 1024
TOKEN = secrets.token_urlsafe(32)
EXT = re.compile(r"^chrome-extension://[a-p]{32}$")
LOCK = threading.Lock()
BACKEND = None

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Do not log frame requests, URLs or credentials.

    def valid_host_origin(self):
        if self.headers.get("Host") != f"{HOST}:{PORT}":
            return False
        origin = self.headers.get("Origin")
        return origin is None or bool(EXT.fullmatch(origin))

    def authenticated(self):
        return self.valid_host_origin() and secrets.compare_digest(
            self.headers.get("X-JTF-Token", ""), TOKEN)

    def response(self, status, result=None):
        data = json.dumps(result if result is not None else {}, allow_nan=False).encode()
        self.send_response(status)
        origin = self.headers.get("Origin", "")
        if EXT.fullmatch(origin):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-JTF-Token")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_OPTIONS(self):
        self.response(200 if self.valid_host_origin() else 403)

    def do_GET(self):
        if not self.authenticated():
            return self.response(403, {"error": "Connection token or origin rejected."})
        if self.path != "/health":
            return self.response(404)
        self.response(200, {"ready": True, "engine": BACKEND.model, "version": BACKEND.version})

    def do_POST(self):
        if not self.authenticated():
            return self.response(403, {"error": "Connection token or origin rejected."})
        if self.path != "/analyze":
            return self.response(404)
        if self.headers.get("Content-Type") not in ("image/png", "image/jpeg"):
            return self.response(415, {"error": "Expected a PNG or JPEG frame."})
        try:
            n = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self.response(400)
        if n < 1 or n > MAX_BYTES:
            return self.response(413, {"error": "Frame is too large."})
        if not LOCK.acquire(blocking=False):
            return self.response(429, {"error": "Model busy; try the next frame."})
        try:
            from PIL import Image
            import numpy as np
            self.connection.settimeout(10)
            body = self.rfile.read(n)
            if len(body) != n:
                return self.response(400, {"error": "Incomplete frame."})
            with Image.open(BytesIO(body)) as img:
                if img.width * img.height > 1920 * 1080:
                    return self.response(413, {"error": "Frame resolution is too large."})
                arr = np.asarray(img.convert("RGB")).copy()[None]
            result = BACKEND.predict_batch(arr)[0]
            self.response(200, result)
        except Exception as exc:
            print("Frame analysis failed:", type(exc).__name__, flush=True)
            self.response(422, {"error": "Could not analyze frame. Check the local companion console."})
        finally:
            LOCK.release()

def main():
    global BACKEND
    p = argparse.ArgumentParser()
    p.add_argument("--weights", help="Path to an authorized local v28 checkpoint; otherwise download through Py-Feat.")
    p.add_argument("--threads", type=int, default=4)
    p.add_argument("--device", default="cpu")
    p.add_argument("--research-use", action="store_true", help="Confirm use consistent with the checkpoint's terms.")
    a = p.parse_args()
    if not a.research_use:
        p.error("Read the model's noncommercial research-use terms and run with --research-use if your use is authorized.")
    print("Loading Py-Feat. This may download authorized models on first run.", flush=True)
    BACKEND = PyFeatBackend(a.weights, a.threads, a.device)
    print(f"Ready at http://{HOST}:{PORT}. Copy this session token into Just the FACS settings:", flush=True)
    print(TOKEN, flush=True)
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Stopping local companion.")
    finally:
        server.server_close()

if __name__ == "__main__":
    main()
