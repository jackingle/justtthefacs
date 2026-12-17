"""Local Py-Feat v2 adapter. No identity model, no remote inference."""
import os
os.environ.setdefault("OMP_NUM_THREADS", "4")
os.environ.setdefault("MKL_NUM_THREADS", "4")
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
import math
import time

CHECKPOINT = "face_multitask_v28.safetensors"
MODEL_ID = "py-feat/face_multitask_v2"
AU_IDS = (1, 2, 4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 17, 20, 23, 24, 25, 26, 28, 43)

class PyFeatBackend:
    def __init__(self, weights=None, threads=4, device="cpu"):
        import torch
        from feat import Detectorv2
        import feat
        self.torch = torch
        torch.set_num_threads(threads)
        try:
            torch.set_num_interop_threads(1)
        except RuntimeError:
            pass
        self.detector = Detectorv2(device=device, identity_model=None,
                                   multitask_weights=weights or None)
        self.au_names = tuple(self.detector.multitask.au_names)
        if tuple(int(x.replace("AU","")) for x in self.au_names) != AU_IDS:
            raise RuntimeError("Unexpected AU schema. Use the pinned Py-Feat v2 checkpoint.")
        self.version = getattr(feat, "__version__", "2.1.5")
        self.model = MODEL_ID + "/" + CHECKPOINT

    def predict_batch(self, images):
        """uint8 N,H,W,3 RGB array -> ordered AU score dictionaries.
        Select the largest detected face (with score tie-break), not an identified person."""
        import numpy as np
        torch = self.torch
        images = np.ascontiguousarray(images, dtype=np.uint8)
        tensor = torch.from_numpy(images).permute(0, 3, 1, 2)
        started = time.perf_counter()
        with torch.inference_mode():
            fex = self.detector.detect(tensor, data_type="tensor",
                                       batch_size=len(images), progress_bar=False)
        elapsed_ms = (time.perf_counter() - started) * 1000
        by_frame = {}
        for frame_index, frame in fex.groupby("frame", sort=False):
            # Py-Feat emits a zero-score placeholder for a frame without a detection.
            face_score_col = next((c for c in ("FaceScore", "face_score") if c in frame), None)
            if face_score_col is None:
                raise RuntimeError("Py-Feat output did not include face detection confidence.")
            valid = frame[frame[face_score_col].notna() & (frame[face_score_col] > 0)]
            if valid.empty:
                continue
            if {"FaceRectWidth", "FaceRectHeight"} <= set(valid.columns):
                area = valid["FaceRectWidth"] * valid["FaceRectHeight"]
                row = valid.loc[area.idxmax()]
            else:
                row = valid.loc[valid[face_score_col].idxmax()]
            scores = {str(int(name.replace("AU", ""))): float(row[name]) for name in self.au_names
                      if math.isfinite(float(row[name]))}
            if len(scores) == len(self.au_names):
                by_frame[int(frame_index)] = {
                    "face": True, "aus": scores, "faceScore": float(row[face_score_col]),
                    "facesDetected": len(valid)
                }
        return [{**by_frame.get(i, {"face": False, "aus": {}, "facesDetected": 0}),
                 "elapsed": elapsed_ms / len(images), "engine": self.model}
                for i in range(len(images))]
