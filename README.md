# Just the FACS — v0.2.0 (Py-Feat v2 research preview)

Just the FACS is an unpacked Manifest V3 extension for Chrome and Microsoft Edge. It reviews facial **movement patterns**, using Py-Feat v2's dedicated AU scoring model through an authenticated local Python companion, or the existing bundled MediaPipe engine as an explicit fallback. Both use a heuristic subset of published expression-related AU pattern rules. It does not identify a person's actual internal emotion, intentions, honesty, or mental state. It is not a certified FACS or genuine EMFACS implementation.

## Install (Windows, macOS or Linux)
1. Extract the ZIP into a folder you can keep (e.g. Documents/Just the FACS). Do not select the ZIP itself.
2. In Chrome, go to `chrome://extensions`. In Edge, go to `edge://extensions`.
3. Turn on **Developer mode**.
4. Choose **Load unpacked** and select the extracted **Just the FACS** folder containing manifest.json (not its parent).
5. Pin the extension from the browser's Extensions menu.
6. Open a YouTube video or another normal web page with an HTML5 video. Click the extension and select **Start live overlay**.
7. If capture is blocked or no video is detected, choose **Open local video lab** and open a local MP4 or WebM. This is also the way to use it with sensitive footage without uploading it.

This package has not been submitted to either browser store. The default engine is Py-Feat v2. Start the local research companion, then in the overlay's settings paste the session token and click **Connect engine**. If you prefer the original standalone browser model, select MediaPipe and click **Connect engine**; no Python is required for that mode.

## Py-Feat v2 companion (Windows)

The Py-Feat v2 checkpoint is restricted to noncommercial research. Read the model terms first: https://huggingface.co/py-feat/face_multitask_v2. The checkpoint is **not** bundled or redistributed. Use only with lawful, authorized video and in accordance with the model terms. Do not use it to infer emotional state or make consequential decisions about someone.

1. Install Python 3.12 and FFmpeg (full **shared-library** build; add its DLL/bin directory to PATH). TorchCodec requires FFmpeg shared libraries; verify `ffmpeg -version` and `ffprobe -version` in a fresh terminal.
2. Open PowerShell in the extracted repository folder and run:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.11.0 torchvision==0.26.0 torchcodec==0.11.0
.\.venv\Scripts\python.exe -m pip install -r research/requirements.txt
.\.venv\Scripts\python.exe research/server.py --research-use
```

3. Wait for the local companion to print its session token (initial launch downloads model files). Keep that terminal open. Enter the token in the extension settings and connect. The token is held only in memory, and frames are sent only to `127.0.0.1:8765`. Identity recognition is disabled.
4. Start the YouTube overlay or local video lab. For high temporal coverage use offline analysis rather than ordinary playback. CPU pilot performance was about 1.8 source frames per second (854×480, four CPU threads). Performance depends on hardware. Even 0.25× playback of 24 fps footage can exceed this. The companion doesn't guarantee real-time video analysis.
5. Stop the server with Ctrl+C. If port 8765 is in use, stop the other service rather than exposing the endpoint to the network.

For macOS and Linux, create a Python 3.12 virtual environment, install compatible PyTorch/TorchVision/TorchCodec builds using their platform instructions, install `research/requirements.txt`, and run `python research/server.py --research-use`. The CPU package versions above were tested in Linux; the Windows installation and extension integration still require a smoke test.

### Offline source-frame analysis

The following command analyzes every decoded frame from a constant-frame-rate MP4, retaining its source frame number, timestamp and all 20 model AU scores:

```powershell
.\.venv\Scripts\python.exe research/benchmark.py "video.mp4" "results.csv" --research-use --every 1
```

For a quick pilot use `--every 24 --window 99.5:100.5`. Keep the resulting private CSV out of public Git. The benchmark estimates timestamps from constant source FPS; it is not intended for variable-frame-rate video. Use `--weights path/to/authorized/v28.safetensors` with either script to use an authorized existing checkpoint.

## Three modes
- **Live:** Large colored expression-pattern label; FACS proxies as a smaller footnote; rule match or partial match; alternative pattern names; media timestamp and blink/jaw confound notes. The two-frame display stabilizer defaults to on; raw analyzed frames are still recorded.
- **Inspect:** Pause, seek, adjust playback speed, approximate previous/next frame (using observed video frame intervals), explicitly analyze the paused frame, review proxy scores, click event timestamps. Frame seeks are approximate; HTML5 seeking and variable-rate video can land on a nearby frame.
- **Report:** Count sampled frames and pattern matches, summarize observed AU proxies and detected brief candidates, click event peaks, export frame CSV, movement-event CSV, JSON, or standalone HTML. Open the HTML report in a browser and Print → Save as PDF.
- **Settings:** Adjust activation threshold (lower = more sensitive), turn the two-sample stabilizer on/off, show/hide the FACS footnote. Drag the overlay by its title or switch corners using the arrow. Click × or use the popup to remove it.

## What the labels mean
Py-Feat v2 provides 20 learned AU presence scores (including AU23 and AU24); they are not FACS intensity grades. MediaPipe outputs 52 blendshape coefficients, which are mapped to approximate AU-like movement scores. Do not directly compare the meaning of the two models' numeric scores. The default 0.42 threshold is retained for testing, not calibrated for Py-Feat or microexpression detection. Both engines use the same experimental pattern rules, not official EMFACS. The updated rules flag exact ties as ambiguous and jaw-only surprise matches as jaw-confounded.

- **Rule match** means the observed proxies crossed the threshold for one of the implemented rules. It is not a statistical confidence score and does not prove an emotion.
- **Partial match** means several required proxies crossed threshold but a full rule did not.
- **Unclassified** means the pattern was ambiguous or poorly supported; no reliable classification is forced. A low-specificity isolated component may be noted separately.
- Labels like “Anger” and “Surprise” mean visible expression category only. Jaw movement during speech, blinking, head pose, camera quality, compression, lighting, individual differences and model bias can all affect output.
- “Brief movement candidate” is an onset/offset bracket of an AU-like movement (excluding blinks) with at least two above-threshold samples, an upper duration bound ≤500 ms and adjacent sample gaps ≤100 ms. This is only a motion candidate, not a verified microexpression. The reported duration is bounded by sampled times, not sub-frame measurement. Seek jumps or long gaps break event tracking.
- A recording is only as complete as the frames captured and processed. Single-frame analysis and fast real-time playback may miss short movements. Use 0.25× speed when possible. Review at higher source FPS / resolution for research. No audio analysis or speech transcript is included. 
- Py-Feat selects the largest detected face per frame, which can be someone other than the intended subject. MediaPipe requests one face. There is no reliable person identity tracking or manual face selection. Do not interpret data across a change of subject.
- Counts are sampled frames, not emotional time or prevalence. Repeated playback can record the same media time in separate segments. Per-session retention is capped (latest 24,000 frame rows, 3,000 completed events); aggregate counts retain the full session. Exports include the activation threshold for each frame.

## Privacy and permissions
The extension activates only when clicked. It requests activeTab and scripting, not permanent website host permissions, webcam, microphone, or background recording. MediaPipe frames are processed inside the extension; Py-Feat frames are transferred to the local Python companion over authenticated loopback HTTP. Neither mode uploads video to the internet. Initial model installation requires internet access, and Py-Feat downloads weights directly to the local model cache. No frame storage, analytics or remote inference. Results live in memory until exported or the tab/overlay is closed. On web pages, frames are sent locally from the content script to the extension iframe using transferable ImageBitmaps. Because the website controls playback and DOM, this is not a tamper-proof forensic tool.

The first release cannot capture all video players. Cross-origin, DRM or other restricted videos may block frame capture, and some sites may block or hide the overlay (including certain native fullscreen implementations). Use the local video lab where you have a lawful video copy. Browser performance and source frame rate can affect sampling. It is intended for consensual or authorized research, not consequential decisions about people.

## Validation status
Pure JavaScript tests cover AU proxies, pattern rules, ambiguity and jaw-confound handling, candidate timings, duplicates, and discontinuities. Python Py-Feat inference was tested on 211 sampled source frames of a 24 fps video, returning 20 AU scores for each frame. This is a pilot, not a ground-truth accuracy validation. No new datasets or privately supplied video/exports are distributed. Browser end-to-end integration still requires the smoke test below.

### Smoke-test checklist
- Load unpacked and check for an error-free extension card.
- Open local lab and load a video with a visible face. Connect the engine. Confirm Py-Feat v2 ready → local analysis, AU values and increasing frame count.
- Pause, step, seek, change speed and switch modes. Verify timestamps and report count.
- Export CSV and JSON; file downloads should contain actual frame samples.
- Open a normal YouTube watch page, start the overlay, play a video and confirm it reports analyzed media timestamps. Try 0.25× playback, move overlay, and click ×.
- If a page cannot provide frames, use the local lab. If the model fails, check extension errors and the DevTools console, then report the error and browser version.

## Source / research references
- Py-Feat v2 model and usage terms: https://huggingface.co/py-feat/face_multitask_v2
- Py-Feat documentation: https://py-feat.org/
- Google MediaPipe Face Landmarker: https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js
- FACS expression mapping reference: https://pmc.ncbi.nlm.nih.gov/articles/PMC7264164/ (Table 3)
- Facial expression interpretation limitations: https://doi.org/10.1177/1529100619832930
- Source package: @mediapipe/tasks-vision 0.10.22-rc.20250304. Bundled WASM and JS, Apache 2.0.
- Face Landmarker float16 model version 1: https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
- Third-party license: vendor/LICENSE.txt. MediaPipe package documentation: vendor/MEDIAPIPE-README.md.

## Developer tests
With Node 18 or later, run:
```sh
node tests/analysis.test.mjs
```
The extension itself needs no build step: all browser assets are bundled.
