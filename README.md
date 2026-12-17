# Just the FACS — v0.1.0 (experimental preview)

Just the FACS is an unpacked Manifest V3 extension for Chrome and Microsoft Edge. It reviews facial **movement patterns**, using MediaPipe's bundled Face Landmarker model and an approximate AU mapping inspired by FACS and published emotion-related pattern rules. It does not identify a person's actual internal emotion, intentions, honesty, or mental state. It is not a certified FACS or genuine EMFACS implementation.

## Install (Windows, macOS or Linux)
1. Extract the ZIP into a folder you can keep (e.g. Documents/Just the FACS). Do not select the ZIP itself.
2. In Chrome, go to `chrome://extensions`. In Edge, go to `edge://extensions`.
3. Turn on **Developer mode**.
4. Choose **Load unpacked** and select the extracted **Just the FACS** folder containing manifest.json (not its parent).
5. Pin the extension from the browser's Extensions menu.
6. Open a YouTube video or another normal web page with an HTML5 video. Click the extension and select **Start live overlay**.
7. If capture is blocked or no video is detected, choose **Open local video lab** and open a local MP4 or WebM. This is also the way to use it with sensitive footage without uploading it.

This package has not been submitted to either browser store. Windows users do not need Node, Python, an API key, or an external server to install or run it. The bundled model initializes locally. No network is required for the model runtime after installation.

## Three modes
- **Live:** Large colored expression-pattern label; FACS proxies as a smaller footnote; rule match or partial match; alternative pattern names; media timestamp and blink/jaw confound notes. The two-frame display stabilizer defaults to on; raw analyzed frames are still recorded.
- **Inspect:** Pause, seek, adjust playback speed, approximate previous/next frame (using observed video frame intervals), explicitly analyze the paused frame, review proxy scores, click event timestamps. Frame seeks are approximate; HTML5 seeking and variable-rate video can land on a nearby frame.
- **Report:** Count sampled frames and pattern matches, summarize observed AU proxies and detected brief candidates, click event peaks, export frame CSV, movement-event CSV, JSON, or standalone HTML. Open the HTML report in a browser and Print → Save as PDF.
- **Settings:** Adjust activation threshold (lower = more sensitive), turn the two-sample stabilizer on/off, show/hide the FACS footnote. Drag the overlay by its title or switch corners using the arrow. Click × or use the popup to remove it.

## What the labels mean
The model outputs 52 facial blendshape coefficients. Those coefficients are NOT FACS Action Unit intensity grades. This extension maps selected blendshapes to approximate AU-like movement scores (0–1), including rough bilateral averages, and evaluates a subset of expression configurations against a user-adjustable threshold. The mapping is a heuristic, not trained, calibrated, benchmarked, or validated against certified FACS labels or spontaneous microexpressions.

- **Rule match** means the observed proxies crossed the threshold for one of the implemented rules. It is not a statistical confidence score and does not prove an emotion.
- **Partial match** means several required proxies crossed threshold but a full rule did not.
- **Unclassified** means the pattern was ambiguous or poorly supported; no reliable classification is forced. A low-specificity isolated component may be noted separately.
- Labels like “Anger” and “Surprise” mean visible expression category only. Jaw movement during speech, blinking, head pose, camera quality, compression, lighting, individual differences and model bias can all affect output.
- “Brief movement candidate” is an onset/offset bracket of an AU-like movement (excluding blinks) with at least two above-threshold samples, an upper duration bound ≤500 ms and adjacent sample gaps ≤100 ms. This is only a motion candidate, not a verified microexpression. The reported duration is bounded by sampled times, not sub-frame measurement. Seek jumps or long gaps break event tracking.
- A recording is only as complete as the frames captured and processed. Single-frame analysis and fast real-time playback may miss short movements. Use 0.25× speed when possible. Review at higher source FPS / resolution for research. No audio analysis or speech transcript is included. 
- One face per frame for now; there is no reliable person identity tracking or multi-face selection. Do not interpret data across a change of subject.
- Counts are sampled frames, not emotional time or prevalence. Repeated playback can record the same media time in separate segments. Per-session retention is capped (latest 24,000 frame rows, 3,000 completed events); aggregate counts retain the full session. Exports include the activation threshold for each frame.

## Privacy and permissions
The extension activates only when clicked. It requests activeTab and scripting, not permanent website host permissions, webcam, microphone, or background recording. Video frames are processed in the extension's own page/overlay, using an included JavaScript/WASM runtime and model; no analytics, remote code, or video upload. Results live in memory until exported or the tab/overlay is closed. On web pages, frames are sent locally from the content script to the extension iframe using transferable ImageBitmaps. Because the website controls playback and DOM, this is not a tamper-proof forensic tool.

The first release cannot capture all video players. Cross-origin, DRM or other restricted videos may block frame capture, and some sites may block or hide the overlay (including certain native fullscreen implementations). Use the local video lab where you have a lawful video copy. Browser performance and source frame rate can affect sampling. It is intended for consensual or authorized research, not consequential decisions about people.

## Validation status
Pure JavaScript unit tests cover AU proxy mapping, blink masking, rule selection, partial matches, event timing bounds, duplicate timestamps, and seek discontinuities. The JavaScript files and manifest are syntax/structure checked. The bundled model was also executed using the Python MediaPipe runtime on a sample video frame; it detected one face and returned all 52 blendshape coefficients. This validates the model asset, not browser integration. Browser end-to-end verification is not available in the build environment; Chrome for Testing could not launch because of the environment's socket restriction. Please perform the smoke test below before relying on the extension.

### Smoke-test checklist
- Load unpacked and check for an error-free extension card.
- Open local lab and load a video with a visible face. Confirm Model ready → Local analysis active, FACS proxy values, and a growing frame count.
- Pause, step, seek, change speed and switch modes. Verify timestamps and report count.
- Export CSV and JSON; file downloads should contain actual frame samples.
- Open a normal YouTube watch page, start the overlay, play a video and confirm it reports analyzed media timestamps. Try 0.25× playback, move overlay, and click ×.
- If a page cannot provide frames, use the local lab. If the model fails, check extension errors and the DevTools console, then report the error and browser version.

## Source / research references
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
