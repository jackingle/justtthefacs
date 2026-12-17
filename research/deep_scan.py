"""Exact, sequential local decode. No playback sampling, no network inference."""
import json
import math
import subprocess
import time
from fractions import Fraction

MAX_FRAMES = 24000
MAX_VIDEO_BYTES = 512 * 1024 * 1024

def normalize_roi(value):
    if value is None:
        return (0., 0., 1., 1.)
    if len(value) != 4:
        raise ValueError("ROI must be x,y,width,height")
    x,y,w,h = map(float,value)
    if not all(math.isfinite(z) for z in (x,y,w,h)) or min(x,y) < 0 or min(w,h)<.08 or x+w>1.000001 or y+h>1.000001:
        raise ValueError("Choose a region within the frame (minimum 8% width/height).")
    return x,y,w,h

def probe_video(path, start=0., end=None):
    if not math.isfinite(start) or start < 0 or (end is not None and (not math.isfinite(end) or end <= start)):
        raise ValueError("Choose a valid start and end time.")
    args=["ffprobe","-v","error","-protocol_whitelist","file,pipe","-format_whitelist","mov,matroska,webm","-select_streams","v:0","-show_streams","-show_frames",
          "-show_entries","stream=width,height,start_time,avg_frame_rate:stream_side_data=rotation:frame=best_effort_timestamp_time","-of","json",str(path)]
    d=json.loads(subprocess.check_output(args, timeout=180))
    if not d.get("streams") or not d.get("frames"):
        raise ValueError("No decodable video frames.")
    s=d["streams"][0]
    if any(int(z.get("rotation",0))%360 for z in s.get("side_data_list",[])):
        raise ValueError("Rotated video: save an upright copy before selecting a region.")
    width,height=int(s["width"]),int(s["height"])
    if width<32 or height<32 or width*height>3840*2160:
        raise ValueError("Use a video up to 4K.")
    try:
        raw=[float(f["best_effort_timestamp_time"]) for f in d["frames"]]
    except (KeyError,TypeError,ValueError):
        raise ValueError("Video has no reliable per-frame timestamps.")
    if not all(math.isfinite(t) for t in raw) or any(b<=a for a,b in zip(raw,raw[1:])):
        raise ValueError("Video timestamps are not strictly increasing. Re-encode to a normal MP4.")
    # HTML video time is relative to the stream start, not its absolute container PTS.
    origin=min(float(s.get("start_time",raw[0])),raw[0])
    times=[max(0.,t-origin) for t in raw]
    selected=[(i,t) for i,t in enumerate(times) if t+1e-7>=start and (end is None or t<=end+1e-7)]
    if not selected:
        raise ValueError("No source frames in the selected interval.")
    if len(selected)>MAX_FRAMES:
        raise ValueError(f"Choose a shorter interval (maximum {MAX_FRAMES:,} source frames per scan).")
    fps=float(Fraction(s.get("avg_frame_rate","0/1"))) or 0
    return {"width":width,"height":height,"fps":fps,"sourceFrames":len(times),"selected":selected,
            "timestampOrigin":origin}

class Cancelled(Exception):
    pass

def scan_video(path, backend, roi=None, start=0., end=None, batch=8, max_width=640, on_ready=lambda meta:None,
               on_batch=lambda rows:None, cancelled=lambda:False, stride=1):
    import numpy as np
    x,y,w,h=normalize_roi(roi)
    meta=probe_video(path,start,end)
    selected=meta.pop("selected")
    first,last=selected[0][0],selected[-1][0]
    if last-first+1 != len(selected):
        raise RuntimeError("Selected interval is not contiguous.")
    if stride not in (1,2,4,8): raise ValueError("Invalid scan density.")
    expected=len(selected)
    selected=selected[::stride]
    last=selected[-1][0]
    W,H=meta["width"],meta["height"]
    # Use even crop dimensions/offsets to match FFmpeg chroma formats.
    cx=min(W-2,int(x*W)//2*2); cy=min(H-2,int(y*H)//2*2)
    cw=max(2,min(W-cx,int(w*W))//2*2);ch=max(2,min(H-cy,int(h*H))//2*2)
    scale=min(1.,max_width/max(cw,ch))
    ow=max(2,round(cw*scale/2)*2);oh=max(2,round(ch*scale/2)*2)
    meta.update({"total":len(selected),"expectedSourceFrames":expected,"sampleStride":stride,"firstFrame":first,"lastFrame":last,"startTime":selected[0][1],
                 "endTime":selected[-1][1],"roi":list((x,y,w,h)),"cropPixels":[cx,cy,cw,ch],"analysisSize":[ow,oh],
                 "sourceFPS":meta.pop("fps"),"decoder":"FFmpeg passthrough + ffprobe per-frame PTS"})
    on_ready(meta)
    if cancelled(): raise Cancelled()
    filt=f"select='between(n,{first},{last})*not(mod(n-{first},{stride}))',crop={cw}:{ch}:{cx}:{cy},scale={ow}:{oh}:flags=bilinear"
    cmd=["ffmpeg","-nostdin","-v","error","-threads","1","-noautorotate","-protocol_whitelist","file,pipe","-format_whitelist","mov,matroska,webm","-i",str(path),
         "-map","0:v:0","-an","-sn","-dn","-filter_threads","1","-vf",filt,"-fps_mode","passthrough",
         "-frames:v",str(len(selected)),"-f","rawvideo","-pix_fmt","rgb24","-threads","1","-"]
    proc=subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    raw_size=ow*oh*3
    try:
        for offset in range(0,len(selected),batch):
            if cancelled(): raise Cancelled()
            indices=selected[offset:offset+batch]
            raw=proc.stdout.read(raw_size*len(indices))
            if len(raw)!=raw_size*len(indices):
                raise RuntimeError("Decoder frame count differs from timestamp probe. Partial result only.")
            images=np.frombuffer(raw,dtype=np.uint8).copy().reshape(len(indices),oh,ow,3)
            result=backend.predict_batch(images)
            if len(result)!=len(indices): raise RuntimeError("Model returned an incomplete batch.")
            rows=[{"sourceFrame":idx,"time":t,**row} for (idx,t),row in zip(indices,result)]
            on_batch(rows)
        if proc.wait(timeout=30)!=0: raise RuntimeError("FFmpeg failed.")
        return meta
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:proc.wait(timeout=5)
            except subprocess.TimeoutExpired:proc.kill();proc.wait()
        if proc.stdout:proc.stdout.close()
