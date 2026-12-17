"""One local deep-analysis job at a time; source file deleted after completion/cancel."""
from pathlib import Path
import secrets
import tempfile
import threading
import time
from deep_scan import scan_video, Cancelled

class DeepJob:
    def __init__(self, options):
        self.id=secrets.token_urlsafe(18)
        self.options=options
        self.folder=tempfile.TemporaryDirectory(prefix="jtf-scan-")
        self.path=Path(self.folder.name)/"source.video"
        self.state="uploading"
        self.rows=[]
        self.meta={}
        self.error=None
        self.start=time.monotonic()
        self.stop=threading.Event()
        self.mutex=threading.Lock()
        self.thread=None
    def status(self, offset=0, limit=0):
        with self.mutex:
            result={"id":self.id,"state":self.state,"processed":len(self.rows),"meta":dict(self.meta),
                    "elapsed":time.monotonic()-self.start,"error":self.error}
            if limit:
                result["rows"]=self.rows[offset:offset+limit]
                result["offset"]=offset
            return result
    def run(self, backend, lock):
        def ready(meta):
            with self.mutex:self.meta=meta;self.state="running"
        def batch(rows):
            with self.mutex:self.rows.extend(rows)
        status="completed";error=None
        try:
            with self.mutex:self.state="probing"
            scan_video(self.path,backend,**self.options,on_ready=ready,on_batch=batch,cancelled=self.stop.is_set)
        except Cancelled:
            status="cancelled"
        except Exception as exc:
            status="failed"
            error=str(exc) if isinstance(exc,ValueError) else "Deep scan failed during decoding or model inference; partial frames, if any, can be exported."
            print("Deep job failed:",type(exc).__name__,flush=True)
        finally:
            try:self.folder.cleanup()
            except OSError:
                print("Could not delete temporary video folder. Remove locally:",self.folder.name,flush=True)
                status="failed";error="Scan ended but temporary file cleanup failed. Check the companion terminal."
            finally:
                with self.mutex:self.state=status;self.error=error
                lock.release()
