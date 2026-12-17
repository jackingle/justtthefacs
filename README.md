# Just the FACS — v0.3.5 research preview

An unpacked Chrome / Microsoft Edge Manifest V3 extension for **visible facial movement review**. Live mode uses bundled MediaPipe by default; Deep Analysis uses Py-Feat v2 through an authenticated local Python companion.

The expression names denote **heuristic visible configurations**, not a person's real feelings, intentions or deception. Neither model provides certified FACS intensity grades or validated microexpression/EMFACS coding. Use only for authorized, nonconsequential research. Py-Feat v2 model weights are not distributed; review the [model terms](https://huggingface.co/py-feat/face_multitask_v2), which restrict use to noncommercial research.

## Install the extension

1. Download/extract the v0.3 branch ZIP. Open the folder containing `manifest.json`; Windows sometimes extracts into another folder of the same name.
2. Open `chrome://extensions` or `edge://extensions`. Enable Developer mode, choose **Load unpacked**, and select that folder. Keep the previous installation separate if desired.
3. Pin Just the FACS. Choose **Start live overlay** on a regular YouTube watch page or **Open live video lab** for your own MP4/WebM.
4. Live mode starts MediaPipe automatically and needs no Python. The gear menu can explicitly switch to experimental live Py-Feat when the companion is connected, and allows cropping to a chosen region.
5. Choose **Deep Analysis · local video** in the popup or **Deep ↗** in the overlay to analyze local video source frames independently of playback. YouTube streams are not silently downloaded or recorded. Deep Analysis needs a video file you are authorized to review.

## Windows companion setup

### One-click setup

In the extracted folder containing `manifest.json`, double-click **setup.bat** (or run `.\setup.bat` from PowerShell). It installs uv if needed, creates/reuses a Python 3.12 virtual environment, installs the pinned CPU dependencies, downloads/checksums the FFmpeg 8.1 full-shared build, and tests imports. Python's required DLL directory is registered automatically at runtime. The setup is per-user; it does not require system-wide Python or a persistent execution-policy change.

After setup, double-click **start.bat**; review the model terms, enter YES only if your use is permitted, and keep the terminal open. Copy the printed token into Deep Analysis or live Py-Feat settings. Initial launch may download authorized model weights. The companion binds to 127.0.0.1:8765 only.

### Already installed v0.2?

Do not reinstall PyTorch if the previous virtual environment and full-shared FFmpeg already work. Either place the new extension in a folder where the existing `.venv` is located in the same folder or its parent, or point the v0.3 launcher to the existing environment explicitly:

```powershell
.\start.bat -PythonPath "C:\path\to\old\.venv\Scripts\python.exe"
```

If FFmpeg was installed to a different folder, set the path to the directory that contains `avcodec-*.dll` and `ffprobe.exe` before running the launcher:

```powershell
$env:JTF_FFMPEG_BIN = "C:\path\to\ffmpeg\bin"
.\start.bat
```

The default directory is `%LOCALAPPDATA%\JustTheFACS\ffmpeg\ffmpeg-8.1-full_build-shared\bin`. The same path used during the v0.2 Windows troubleshooting is recognized automatically.

### NVIDIA GPU acceleration (optional)

With a compatible NVIDIA GPU and up-to-date driver supporting CUDA 13.0, run:

```powershell
.\setup.bat -Cuda
.\start.bat -Device cuda
```

This switches the chosen environment to PyTorch 2.11.0 + CUDA 13.0, TorchVision 0.26.0 + CUDA 13.0, and TorchCodec 0.13.0 + CUDA 13.0 (the 0.11 Windows CUDA wheel is unavailable). It requires a large download. CPU is the default setup; NVIDIA CUDA is optional, not a requirement or guarantee of real-time analysis. `start.bat -Device auto` is the default and selects CUDA if usable, otherwise CPU. Use `start.bat -Device cpu -Threads 4` to explicitly select CPU. AMD and Intel GPU backends are not implemented. The CUDA path has not been exercised on NVIDIA hardware in this build environment; verify the setup's import and CUDA smoke tests before relying on it.

### macOS / Linux (manual)

Use Python 3.12 and a platform-compatible FFmpeg installation with shared libraries. Install pinned compatible PyTorch, TorchVision and TorchCodec builds per their platform documentation, then install `research/requirements.txt` and run `python research/server.py --research-use --device auto` from the environment. On Linux CPU, the tested versions were torch 2.11.0+cpu, torchvision 0.26.0+cpu, torchcodec 0.11.0+cpu and py-feat 2.1.5. No remote Python server is needed.

## Deep Analysis workflow

- Open a local MP4/MOV/WebM up to 512 MB. For rotated videos, re-encode an upright copy first. Choose a segment or the entire video (at most 24,000 frames per job). The browser's preview needs a supported codec.
- Pause on a representative frame, draw the **target face region** or adjust its coordinates, leaving space for movement. The Py-Feat adapter filters RetinaFace detections to the largest candidate **before** multitask inference. It reports all detections within the analysis region and whether a face was analyzed. The crop is fixed spatially; it does not track identity, and may miss a moving subject or switch subjects. Review the multi-face warning and choose a sufficiently large but focused region.
- Choose maximum input dimension (480, 640 or 960) and batch size (1–16); default 640 and 8. A smaller face region/size reduces processing work but can lose detail, so visually inspect it. The companion probes timestamps and uses FFmpeg sequential decoded frames in passthrough mode, not HTML video seeks or playback sampling.
- Click Start deep scan. Progress shows the actual processed/source frame count and rough speed/ETA. Work proceeds independently of playback; you may pause or review the video. Cancel after the current batch. Scan results remain in companion memory until replaced, forgotten, or the server stops; a reconnect with the same token can recover them. The uploaded file is a temporary local copy and is normally deleted after completion, cancellation, or failure. A force-killed process may leave an OS temporary file.
- Review frame indexes, timestamps, visible AU scores, pattern match quality, onset/apex/offset and duration bounds. Click a row or event to seek the same locally selected video; media element seeks are approximate, but scan timestamps are the decoded source timestamps, not playback seeks.
- Edit each AU threshold to reclassify existing scores without re-running the model. The default is now .25; .15/.20/.30/.42 sensitivity presets are available. Lower thresholds can increase false positives and merge movements. The **optional subject baseline** is an explicitly chosen interval of at least 10 face frames; the median, median absolute deviation (MAD) and minimum rise define a conservative effective threshold, max(manual threshold, median + max(margin, 3×MAD)). Values above 1 effectively disable that AU. Do not assume the baseline is neutral or the same person unless you verify it yourself.
- Exports include frame CSV (all 20 raw AU scores, per-AU thresholds, baseline deltas), JSON (raw results, source metadata, coverage, calibration, events) and events CSV/standalone HTML. Print the HTML report to PDF. Calibration never changes raw inference scores. Thresholds and hysteresis are exploratory and require ground-truth validation against certified FACS coding.

## Temporal events and coverage

A short movement candidate requires a bounded onset/offset across contiguous samples, at least two activated/continuing samples, upper duration bound ≤500 ms and gaps ≤100 ms. Deep Analysis can apply a separate lower release threshold (hysteresis) to avoid noise-induced breaks. AU43 (eye closure) and AU45 (blink) are excluded from brief candidates. Movements at the start/end of a scan or interrupted by missing faces may be unbounded and not counted. One-frame bounded peaks are listed separately as single-frame candidates; they are not verified microexpressions. Rapid-candidate totals are not evidence of concealed emotion or deception.

Deep coverage counts actual decoded frames vs selected source frames. Variable frame rate is supported if FFprobe supplies strictly increasing presentation timestamps; invalid timestamps are rejected instead of guessed. A partial failure/cancel is labeled. Live coverage is approximate (repeated playback and seeks can affect counts); the overlay and report warn below 95% or if any within-segment gap exceeds 100 ms. Even complete video-frame coverage cannot prove a microexpression or guarantee sufficient frame rate. If the model fails to find the target, coverage of detected faces is separately reported. No claim about a person's emotional state is justified by an AU score.

## Offline CLI

The companion Deep Analysis mode is preferred for a timestamp-accurate full-source scan. The v0.2 pilot benchmark remains available for constant-frame-rate MP4s, for example:

```powershell
.\.venv\Scripts\python.exe research/benchmark.py "video.mp4" "results.csv" --research-use --every 24 --window 70:72 --device auto
```

It samples exact source frame indexes under the constant frame-rate assumption and uses the same single-face adapter. Use a full-source deep scan rather than the pilot for temporal movement analysis.

## Privacy and limitations

- Extension starts on demand; `activeTab`, `scripting` and local companion host permission only. Video frames and files never go to an internet inference service; model installation can download licensed weights.
- The companion accepts an ephemeral token, checks loopback Host and extension Origin, restricts deep-file decoding to local MP4/MOV/Matroska/WebM demuxers, limits request sizes and uses one model job at a time. Do not expose it to the network. Close it when finished; the token is not persisted by the extension.
- No facial identity model, recognition, audio analysis, truthfulness assessment, or consequential decision use. Browser capture may be restricted by protected content or site behavior.
- Live capture remains opportunistic; Deep Analysis is offline and not a live YouTube recorder. Larger inputs, multiple faces at detection time and hardware affect speed. No real-time throughput promise.

## Validation and smoke test

- Run `node --test tests/*.test.mjs` for pattern/coverage/calibration/temporal regression tests.
- Run `python -m unittest discover -s research -p 'test_*.py'` for exact decode/crop and pre-inference selection checks (requires Python, NumPy and FFmpeg).
- Linux CPU model and loopback API were exercised on 12 consecutive frames of a local source video with a face-region crop, including auth rejection, ROI validation, pagination and cleanup. The actual browser integration, Windows setup scripts, and CUDA inference require user smoke testing.
- Load v0.3 in Chrome or Edge and start Live overlay: confirm MediaPipe begins automatically; check settings, pause/seek, frame reports and coverage warnings. Open Deep Analysis, start companion, connect token, choose a local video, draw target region, scan approximately 1–2 seconds initially. Verify selected frame count, all AU scores, calibration/reclassification and exports before scanning the entire video.

## References

- [Py-Feat](https://py-feat.org/) and [Py-Feat v2 research model](https://huggingface.co/py-feat/face_multitask_v2)
- [PyTorch CPU/CUDA wheel indexes](https://download.pytorch.org/whl/) and [TorchCodec compatibility](https://github.com/meta-pytorch/torchcodec)
- [FFmpeg 8.1 shared WinGet manifest and SHA256](https://github.com/microsoft/winget-pkgs/blob/master/manifests/g/Gyan/FFmpeg/Shared/8.1/Gyan.FFmpeg.Shared.installer.yaml)
- [TorchCodec Windows DLL loader issue](https://github.com/meta-pytorch/torchcodec/issues/1014)
- [Google MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js)
- [FACS expression-pattern reference](https://pmc.ncbi.nlm.nih.gov/articles/PMC7264164/) (Table 3)
- [Limits of inferring emotion from facial movement](https://doi.org/10.1177/1529100619832930)
- Bundled MediaPipe package @mediapipe/tasks-vision 0.10.22-rc.20250304 and Face Landmarker model v1, with license in `vendor/LICENSE.txt`.

### v0.3.1: Reuse results instead of repeating inference

Open Deep Analysis and choose **Import report JSON** to reopen a v0.3 Deep Analysis export. No companion is needed to change thresholds, filter all full-rule matches (including secondary matches), or page through movement events. To seek the original video, open it before import or attach it when prompted. Use only the matching original footage.

A fixed ROI crop is optional; it is not identity tracking. **Scan density** defaults to every source frame; the updated companion additionally supports every 2nd, 4th, or 8th frame for quicker previews. Sparse previews explicitly report reduced coverage and cannot establish reliable brief-event timing. A companion restart using the updated files is needed for quick previews, not report import.

In both live engines the threshold starts at .25 and display stabilization is off; choose a higher threshold if false positives are excessive. Current-frame full rule matches appear separately from the main display. These are exploratory classification rules, not certified FACS coding or reliable inference of a person's emotions.

### v0.3.2: Best-fit expression labels

The main display ranks supported patterns using continuous AU scores, including subthreshold components, and shows candidates even when only one relevant AU crosses the threshold. The evidence label and competing fits remain visible. Lip press and tightening support anger-associated patterns; unilateral mouth activity is required for a full contempt rule. If only nonspecific movements such as blinking or jaw opening are active, the display says Movement only rather than inventing an emotion. No active AUs means none crossed the threshold. The rankings are heuristic compatibility scores, not emotion probabilities. The Deep Analysis report viewer can also import continuous Live JSON exports; live samples remain labeled as sampled and are not treated as full source frames.

### v0.3.3: MediaPipe Enhanced live mode (experimental)

The new default runs in the browser without a Python companion. It uses the bundled Face Landmarker with the original blendshapes and a lightweight landmark-based mouth compression estimator. It adds AU23, AU25 and AU28 proxies and supplements AU24 with independent shape and blendshape corroboration. Ordinary mouth closure alone does not constitute lip pressing. Adaptive geometry reference uses up to 150 recent eligible closed-mouth samples (at least ten with similar pose); this is not automatically a neutral expression. For a manual reference, pause on a comfortably closed resting mouth, analyze, then choose **Set resting mouth**. Seeking, detection loss, or starting a new session resets the reference.

Settings allow **MediaPipe Original** for an A/B comparison; **GPU preferred / CPU fallback** tries the browser GPU, then uses CPU if creation or inference fails. Enhanced defaults to a 0.20 mouth threshold separately from the 0.25 global threshold. Automatic ROI uses previous face landmarks and periodically refreshes the full selected region, not identity tracking. Disable automatic crop or use the manual target face region if multiple faces are present.

The Inspect view displays raw vs enhanced AU24, AU23 and reference status. JSON exports retain raw blendshape-derived AU scores, enhanced values, geometry evidence, delegate and auto-crop metadata; CSV includes key comparison fields. Live speed displays measured sample throughput; frame coverage is separate. This new heuristic has synthetic regression coverage; real-device output/accuracy requires A/B testing against the original adapter, Py-Feat and human FACS annotations. Do not equate AU proxies with calibrated FACS intensity or expression labels with internal emotions.


### v0.3.4: Contradiction-aware Fear / Surprise scoring

Raised brows (AU1+AU2) and upper lid raise (AU5) support Surprise; AU25 (lips part) does not contradict that fit. If AU4, AU7 or AU20 also crosses its threshold with that full upper-face pattern, Surprise is excluded from the winning and alternative fits and recorded separately with the conflicting AUs. With only partial upper-face evidence, tension reduces the Surprise score rather than automatically excluding it. AU1+AU2+AU7 supports a partial Fear-associated pattern, including when AU5 is present. AU7 alone is nonspecific and is not a Fear rule. Blinks and eye closure exclude AU5/AU7 from the classifier without deleting their raw scores. Mouth and smile contradictions also apply smaller, grouped penalties to competing fits.

Live and Deep Analysis share these rules. The live overlay and frame inspector indicate exclusions and penalties; JSON and CSV preserve the scored and excluded candidates and conflicting AUs. Uncontested full-rule counts exclude contradicted matches. Import existing report JSON in Deep Analysis to recalculate from stored scores without inference. No companion or detector update is required. These are exploratory expression-configuration heuristics, not standardized EMFACS criteria or a validated classification of a person's emotional state; in particular, stable anatomical features and detector errors can still alter AU scores.


### v0.3.5: Expression-first video reports

The Report tab opens automatically when playback ends (also accessible before the end). Live and Deep Analysis reports now lead with an expression distribution and a concise plain-language summary. Percentages use one best-fit emotion-associated label per classified sample; weak and partial matches are included, and secondary matches are not double counted. Counts of face frames without an expression label and frames without a usable face are shown separately to make the denominator explicit. These are percentages of analyzed classified frames, not estimates of emotional intensity, confidence or duration. The existing AU evidence, rule-fit counts, timing and coverage are retained below. JSON includes the structured expressionSummary; HTML exports include the same summary and explanation. No detection or companion changes.
