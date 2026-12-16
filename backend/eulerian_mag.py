"""Real MIT Eulerian Video Magnification (Wu et al., SIGGRAPH 2012) — CUDA & OpenCV.

Supports:
 1. Real-time live webcam/video IIR magnification with Side-by-Side Split-Screen ('RAW | MAG')
    and selectable Pulse-Color (Gaussian) vs Micro-Motion (Laplacian) modes.
 2. Full batch video clip magnification with SciPy zero-phase Butterworth bandpass filtering.
"""

from __future__ import annotations

import time
import uuid
from pathlib import Path
from typing import Literal

import cv2
import numpy as np
from scipy.signal import butter, sosfiltfilt

from backend.models import EulerianProcessResult


class LiveEulerianFilter:
    """Zero-lag recursive IIR temporal bandpass magnifier for live HD webcam streaming."""

    def __init__(
        self,
        alpha: float = 30.0,
        mode: Literal["pulse_color", "motion_amp"] = "pulse_color",
        split_ratio: float = 0.5,
        r1: float = 0.42,
        r2: float = 0.06,
    ) -> None:
        """Initialize dual-exponential IIR temporal filter state.

        Args:
            alpha: Amplification gain (8..80x).
            mode: 'pulse_color' (Gaussian skin blood-flow) or 'motion_amp' (Laplacian edge motion).
            split_ratio: Horizontal split position (0.0 = 100% MAG, 0.5 = 50/50 RAW|MAG).
            r1: Fast low-pass EMA coefficient.
            r2: Slow low-pass EMA coefficient.
        """
        self.alpha = alpha
        self.mode: Literal["pulse_color", "motion_amp"] = mode
        self.split_ratio = split_ratio
        self.r1 = r1
        self.r2 = r2
        self._low1: np.ndarray | None = None
        self._low2: np.ndarray | None = None

    def reset(self) -> None:
        """Reset temporal IIR filter memory."""
        self._low1 = None
        self._low2 = None

    def process_frame(self, frame_bgr: np.ndarray) -> np.ndarray:
        """Amplify invisible temporal color or micro-motion oscillations with optional split-screen.

        Args:
            frame_bgr: Input uint8 BGR frame.

        Returns:
            Magnified uint8 BGR frame (with crisp RAW | EULERIAN divider if split_ratio > 0).
        """
        h, w = frame_bgr.shape[:2]
        levels = 3 if self.mode == "pulse_color" else 2
        small = frame_bgr.astype(np.float32) / 255.0
        for _ in range(levels):
            small = cv2.pyrDown(small)

        if self.mode == "motion_amp":
            low = cv2.pyrUp(cv2.pyrDown(small))
            low = cv2.resize(low, (small.shape[1], small.shape[0]))
            band_in = small - low
        else:
            band_in = small

        if self._low1 is None or self._low1.shape != band_in.shape:
            self._low1 = band_in.copy()
            self._low2 = band_in.copy()
            return frame_bgr

        self._low1 = (1.0 - self.r1) * self._low1 + self.r1 * band_in
        self._low2 = (1.0 - self.r2) * self._low2 + self.r2 * band_in
        band = (self._low1 - self._low2) * self.alpha

        up = band
        for _ in range(levels):
            up = cv2.pyrUp(up)
        up = cv2.resize(up, (w, h), interpolation=cv2.INTER_LINEAR)

        if self.mode == "motion_amp":
            up[:, :, 0] *= 0.65
            up[:, :, 2] *= 0.65

        mag = np.clip(((frame_bgr.astype(np.float32) / 255.0) + up) * 255.0, 0.0, 255.0).astype(
            np.uint8
        )

        # Optional side-by-side RAW | EULERIAN comparison divider
        split_x = int(np.clip(self.split_ratio, 0.0, 0.95) * w)
        if split_x > 8:
            out = mag.copy()
            out[:, :split_x] = frame_bgr[:, :split_x]
            cv2.line(out, (split_x, 0), (split_x, h), (26, 140, 255), 2)
            cv2.putText(
                out,
                "RAW",
                (10, 22),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.55,
                (200, 220, 240),
                1,
                cv2.LINE_AA,
            )
            mode_lbl = "PULSE" if self.mode == "pulse_color" else "MOTION"
            tag = f"EULERIAN {int(self.alpha)}x ({mode_lbl})"
            cv2.putText(
                out,
                tag,
                (split_x + 10, 22),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.55,
                (26, 140, 255),
                1,
                cv2.LINE_AA,
            )
            return out

        return mag


def _open_web_writer(
    out_base: Path, fps: float, size: tuple[int, int]
) -> tuple[Path, cv2.VideoWriter]:
    """Open the most browser-compatible OpenCV VideoWriter available on Windows."""
    candidates = [
        (".mp4", "avc1"),
        (".mp4", "mp4v"),
        (".webm", "VP90"),
    ]
    for ext, fourcc_str in candidates:
        path = out_base.with_suffix(ext)
        writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*fourcc_str), fps, size)
        if writer.isOpened():
            return path, writer
        writer.release()
    raise RuntimeError("No usable OpenCV video encoder found on this system.")


def magnify_video_file(
    input_path: Path,
    output_dir: Path,
    mode: Literal["pulse_color", "motion_amp"] = "pulse_color",
    alpha: float = 35.0,
    freq_low_hz: float = 0.80,
    freq_high_hz: float = 2.40,
    max_frames: int = 300,
) -> EulerianProcessResult:
    """Run full MIT Eulerian Video Magnification on a local video clip."""
    t0 = time.perf_counter()
    cap = cv2.VideoCapture(str(input_path))
    if not cap.isOpened():
        raise ValueError(f"Could not open video file: {input_path.name}")

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    if fps < 8.0 or fps > 120.0:
        fps = 30.0

    frames: list[np.ndarray] = []
    while len(frames) < max_frames:
        ok, frame = cap.read()
        if not ok:
            break
        h, w = frame.shape[:2]
        if w > 640:
            scale = 640.0 / w
            new_w = int((w * scale) // 16) * 16
            new_h = int((h * scale) // 16) * 16
            frame = cv2.resize(
                frame, (max(64, new_w), max(64, new_h)), interpolation=cv2.INTER_AREA
            )
        else:
            new_w = max(64, (w // 16) * 16)
            new_h = max(64, (h // 16) * 16)
            if (new_w, new_h) != (w, h):
                frame = cv2.resize(frame, (new_w, new_h), interpolation=cv2.INTER_AREA)
        frames.append(frame)
    cap.release()

    if len(frames) < 24:
        raise ValueError(
            "Video clip must contain at least 24 frames (~1 second) for Eulerian filtering."
        )

    nyq = 0.5 * fps
    lo = float(np.clip(freq_low_hz, 0.15, nyq - 0.5))
    hi = float(np.clip(freq_high_hz, lo + 0.2, nyq - 0.1))
    sos = butter(3, [lo, hi], btype="bandpass", fs=fps, output="sos")

    n_frames = len(frames)
    height, width = frames[0].shape[:2]
    pyr_level = 3 if mode == "pulse_color" else 2

    spatial_stack: list[np.ndarray] = []
    for frm in frames:
        cur = frm.astype(np.float32) / 255.0
        for _ in range(pyr_level):
            cur = cv2.pyrDown(cur)
        if mode == "motion_amp":
            low = cv2.pyrUp(cv2.pyrDown(cur))
            low = cv2.resize(low, (cur.shape[1], cur.shape[0]))
            cur = cur - low
        spatial_stack.append(cur)

    tensor = np.stack(spatial_stack, axis=0)
    filtered = sosfiltfilt(sos, tensor, axis=0)

    mean_green = np.mean(filtered[:, :, :, 1], axis=(1, 2))
    spec = np.abs(np.fft.rfft(mean_green * np.hanning(n_frames))) ** 2
    freqs = np.fft.rfftfreq(n_frames, d=1.0 / fps)
    valid = (freqs >= lo) & (freqs <= hi)
    peak_bpm: float | None = None
    if np.any(valid):
        pk_hz = float(freqs[valid][int(np.argmax(spec[valid]))])
        peak_bpm = round(pk_hz * 60.0, 1)

    job_id = uuid.uuid4().hex[:10]
    out_path, writer = _open_web_writer(output_dir / f"eulerian_{job_id}", fps, (width, height))
    try:
        for i in range(n_frames):
            amp = filtered[i] * float(alpha)
            up = amp
            for _ in range(pyr_level):
                up = cv2.pyrUp(up)
            up = cv2.resize(up, (width, height), interpolation=cv2.INTER_LINEAR)
            if mode == "motion_amp":
                up[:, :, 0] *= 0.65
                up[:, :, 2] *= 0.65
            combined = (frames[i].astype(np.float32) / 255.0) + up
            out_u8 = np.clip(combined * 255.0, 0.0, 255.0).astype(np.uint8)
            writer.write(out_u8)
    finally:
        writer.release()

    elapsed = round(time.perf_counter() - t0, 2)
    return EulerianProcessResult(
        job_id=job_id,
        mode=mode,
        video_url=f"/api/eulerian/files/{out_path.name}",
        fps=round(fps, 2),
        frame_count=n_frames,
        width=width,
        height=height,
        alpha=alpha,
        freq_low_hz=lo,
        freq_high_hz=hi,
        estimated_peak_bpm=peak_bpm,
        processing_sec=elapsed,
    )
