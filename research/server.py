"""Authenticated loopback-only Py-Feat endpoint for the research extension."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import argparse
import json
import math
import re
import secrets
import threading
from urllib.parse import urlsplit, parse_qs
from deep_scan import MAX_VIDEO_BYTES, normalize_roi
from jobs import DeepJob
from pyfeat_backend import PyFeatBackend

HOST = "127.0.0.1"
PORT = 8765
MAX_BYTES = 4 * 1024 * 1024
TOKEN = secrets.token_urlsafe(32)
EXT = re.compile(r"^chrome-extension://[a-p]{32}$")
LOCK = threading.Lock()
BACKEND = None
JOB = None
JOB_GUARD = threading.Lock()

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Do not log frame requests, URLs or credentials.

    def valid_host_origin(self):
        if self.headers.get("Host") != f"{HOST}:{PORT}":
            return False
        origin = self.headers.get("Origin")
        return origin is None or bool(EXT.fullmatch(origin))

    def authenticated(self):
        token=self.headers.get("X-JTF-Token", "")
        return self.valid_host_origin() and token.isascii() and secrets.compare_digest(token, TOKEN)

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
        url=urlsplit(self.path)
        if url.path == "/health":
            return self.response(200, {"ready": True, "engine": BACKEND.model, "version": BACKEND.version,
                                       "apiVersion": 3, "sampleStride": True, "device": BACKEND.device, "deep": True})
        if url.path == "/deep/active":
            return self.response(200, {"job": JOB.status() if JOB else None})
        if url.path.startswith("/deep/") and JOB and url.path == "/deep/"+JOB.id:
            try:
                q=parse_qs(url.query)
                offset=int(q.get("offset",["0"])[0]);limit=int(q.get("limit",["0"])[0])
                if offset<0 or not 0<=limit<=256:raise ValueError()
            except ValueError:return self.response(400,{"error":"Invalid result page."})
            return self.response(200,JOB.status(offset,limit))
        return self.response(404)

    def do_POST(self):
        global JOB
        if not self.authenticated():
            return self.response(403, {"error": "Connection token or origin rejected."})
        url=urlsplit(self.path)
        if url.path == "/deep":
            return self.start_deep(url)
        if JOB and url.path == "/deep/"+JOB.id+"/cancel":
            JOB.stop.set()
            return self.response(200,JOB.status())
        if JOB and url.path == "/deep/"+JOB.id+"/forget":
            with JOB_GUARD:
                if JOB.state in ("uploading","probing","running"):
                    return self.response(409,{"error":"Cancel or finish this job first."})
                JOB=None
            return self.response(200,{"cleared":True})
        if url.path != "/analyze":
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

    def start_deep(self, url):
        global JOB
        if self.headers.get("Content-Type","").split(";")[0] not in ("application/octet-stream","video/mp4","video/webm","video/quicktime"):
            return self.response(415,{"error":"Expected a locally selected video file."})
        try:
            n=int(self.headers.get("Content-Length","0"))
            q=parse_qs(url.query)
            get=lambda k,default:q.get(k,[default])[0]
            roi=normalize_roi([float(x) for x in get("roi","0,0,1,1").split(",")])
            start=float(get("start","0"));end=float(get("end","")) if get("end","") else None
            batch=int(get("batch","8"));max_width=int(get("size","640"));stride=int(get("stride","1"))
            if stride not in (1,2,4,8) or not 1<=batch<=16 or max_width not in (480,640,960) or not math.isfinite(start) or start<0 or (end is not None and (not math.isfinite(end) or end<=start)):
                raise ValueError()
        except (ValueError,TypeError):
            return self.response(400,{"error":"Invalid range, region or batch options."})
        if not 0<n<=MAX_VIDEO_BYTES:
            return self.response(413,{"error":"Select a local video no larger than 512 MB."})
        with JOB_GUARD:
            if JOB and JOB.state in ("uploading","probing","running"):
                return self.response(409,{"error":"Another deep scan is active."})
            if not LOCK.acquire(blocking=False):
                return self.response(429,{"error":"Engine busy. Pause live analysis before starting a deep scan."})
            try: JOB=DeepJob({"roi":roi,"start":start,"end":end,"batch":batch,"max_width":max_width,"stride":stride})
            except Exception:
                LOCK.release();return self.response(500,{"error":"Could not create the private temporary scan file."})
            job=JOB
        try:
            self.connection.settimeout(30)
            remaining=n
            with job.path.open("wb") as f:
                while remaining:
                    if job.stop.is_set():raise RuntimeError("Cancelled.")
                    chunk=self.rfile.read(min(remaining,1024*1024))
                    if not chunk:raise RuntimeError("Incomplete upload.")
                    f.write(chunk);remaining-=len(chunk)
            thread=threading.Thread(target=job.run,args=(BACKEND,LOCK),daemon=False)
            job.thread=thread
            thread.start()
        except Exception:
            job.folder.cleanup()
            with job.mutex:job.state="failed";job.error="Video transfer interrupted."
            LOCK.release()
            return self.response(422,{"error":"Video transfer interrupted."})
        return self.response(202,job.status())

def main():
    global BACKEND
    p = argparse.ArgumentParser()
    p.add_argument("--weights", help="Path to an authorized local v28 checkpoint; otherwise download through Py-Feat.")
    p.add_argument("--threads", type=int, default=4)
    p.add_argument("--device", choices=("auto","cpu","cuda"), default="auto")
    p.add_argument("--research-use", action="store_true", help="Confirm use consistent with the checkpoint's terms.")
    a = p.parse_args()
    if not a.research_use:
        p.error("Read the model's noncommercial research-use terms and run with --research-use if your use is authorized.")
    print("Loading Py-Feat. This may download authorized models on first run.", flush=True)
    BACKEND = PyFeatBackend(a.weights, a.threads, a.device)
    print(f"Ready at http://{HOST}:{PORT} ({BACKEND.device.upper()}). Copy this session token into Just the FACS settings:", flush=True)
    print(TOKEN, flush=True)
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Stopping local companion.")
    finally:
        server.server_close()
        if JOB and JOB.state in ("uploading","probing","running"):
            JOB.stop.set()
            if getattr(JOB,"thread",None): JOB.thread.join()

if __name__ == "__main__":
    main()
