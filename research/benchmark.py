"""Offline video benchmark. Constant-rate source only; source-frame indices retained.
Usage: python research/benchmark.py path.mp4 results.csv --every 1
       python research/benchmark.py path.mp4 results.csv --every 24 --window 70:72
"""
import argparse, csv, json, subprocess, time, os
from fractions import Fraction
import numpy as np
from pyfeat_backend import PyFeatBackend, AU_IDS

def main():
    p=argparse.ArgumentParser()
    p.add_argument("video")
    p.add_argument("output")
    p.add_argument("--weights")
    p.add_argument("--research-use", action="store_true", help="Confirm use consistent with checkpoint terms.")
    p.add_argument("--every", type=int, default=1)
    p.add_argument("--window", action="append", default=[], help="Additional dense interval, start:end seconds")
    p.add_argument("--batch", type=int, default=8)
    p.add_argument("--threads", type=int, default=4)
    p.add_argument("--device", choices=("auto","cpu","cuda"), default="auto")
    args=p.parse_args()
    if not args.research_use: p.error("Review noncommercial research-use terms and pass --research-use if authorized.")
    if args.every<1 or args.batch<1: p.error("every and batch must be positive")
    meta=json.loads(subprocess.check_output(["ffprobe","-v","error","-select_streams","v:0",
      "-show_entries","stream=width,height,avg_frame_rate,r_frame_rate,nb_frames,duration","-of","json",args.video]))
    st=meta["streams"][0]; width,height=int(st["width"]),int(st["height"])
    fps=Fraction(st["avg_frame_rate"])
    if fps != Fraction(st["r_frame_rate"]): raise SystemExit("This benchmark requires a constant frame-rate source.")
    n=int(st["nb_frames"]); windows=[]
    for item in args.window:
        a,b=map(float,item.split(":")); windows.append((max(0,int(a*fps)), min(n-1,int(b*fps)+1)))
    indices=[i for i in range(n) if i%args.every==0 or any(a<=i<=b for a,b in windows)]
    select="not(mod(n,"+str(args.every)+"))"+"".join(f"+between(n,{a},{b})" for a,b in windows)
    print(f"Loading model; selected {len(indices)} of {n} source frames at {float(fps):.6f} fps",flush=True)
    backend=PyFeatBackend(args.weights,args.threads,args.device)
    proc=subprocess.Popen(["ffmpeg","-v","error","-threads","1","-i",args.video,
      "-filter_threads","1","-vf","select='"+select+"'","-fps_mode","passthrough","-an","-f","rawvideo","-pix_fmt","rgb24","-"],stdout=subprocess.PIPE)
    started=time.monotonic(); processed=0; raw_size=width*height*3
    try:
        with open(args.output,"w",newline="",encoding="utf-8") as f:
            keys=["source_frame","media_time_s","face","faceScore","facesDetected","inference_ms"]+["AU%02d"%id for id in AU_IDS]
            writer=csv.DictWriter(f,fieldnames=keys);writer.writeheader()
            for off in range(0,len(indices),args.batch):
                inds=indices[off:off+args.batch]
                raw=proc.stdout.read(raw_size*len(inds))
                if len(raw)!=raw_size*len(inds): raise RuntimeError("Decoded frame count differed from expected.")
                images=np.frombuffer(raw,dtype=np.uint8).copy().reshape(len(inds),height,width,3)
                rows=backend.predict_batch(images)
                for idx,row in zip(inds,rows):
                    writer.writerow({"source_frame":idx,"media_time_s":float(idx/fps),"face":row["face"],
                        "faceScore":row.get("faceScore"),"facesDetected":row["facesDetected"],"inference_ms":row["elapsed"],
                        **{"AU%02d"%int(id):score for id,score in row["aus"].items()}})
                f.flush(); processed+=len(inds)
                if processed==len(inds) or processed%32==0 or processed==len(indices):
                    print(f"{processed}/{len(indices)} frames · {processed/max(.001,time.monotonic()-started):.1f} fps",flush=True)
        if proc.wait()!=0: raise RuntimeError("ffmpeg failed")
    finally:
        if proc.poll() is None: proc.terminate();proc.wait()
    print(f"Completed {processed} frames in {time.monotonic()-started:.1f}s",flush=True)

if __name__=="__main__": main()
