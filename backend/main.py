"""FastAPI server for Scorpion Vision // Voight-Kampff v2.0 local CV & rPPG engine."""

from __future__ import annotations

import base64
import tempfile
from dataclasses import asdict
from pathlib import Path
from typing import Any, Literal

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from backend.config import PROJECT_ROOT, get_settings
from backend.eulerian_mag import LiveEulerianFilter, magnify_video_file
from backend.models import (
    EulerianProcessResult,
    QuestionMarkRequest,
    SessionCreateRequest,
    TelemetryPacket,
)
from backend.rppg_engine import PosRppgEngine, RppgReading
from backend.storage import VisionStorage
from backend.stress_analyzer import VoightKampffAnalyzer

settings = get_settings()
storage = VisionStorage(settings.db_path)


def _detect_gpu_label() -> str:
    """Detect local CUDA GPU name cleanly without slowing down startup if absent."""
    try:
        import torch

        if torch.cuda.is_available():
            return f"{torch.cuda.get_device_name(0)} (CUDA)"
    except Exception:
        pass
    return "CPU / WebGL GPU"


GPU_LABEL = _detect_gpu_label()

app = FastAPI(
    title="Scorpion Vision // Voight-Kampff v2.0",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

_latest_state: dict[str, Any] = {"bpm": None, "stress_index": None}


@app.get("/api/health")
def health() -> dict[str, Any]:
    """Return engine status and detected local GPU/OpenCV hardware."""
    return {
        "status": "online",
        "engine": "Scorpion Vision // Voight-Kampff v2.0",
        "opencv": cv2.__version__,
        "gpu": GPU_LABEL,
        "db_path": str(settings.db_path),
    }


@app.get("/api/sessions")
def list_sessions() -> list[dict[str, Any]]:
    """List recent stored Voight-Kampff sessions."""
    return storage.list_sessions(limit=25)


@app.post("/api/sessions")
def create_session(req: SessionCreateRequest) -> dict[str, Any]:
    """Create a new interrogation / biometric tracking session."""
    return storage.create_session(req.subject_label, req.notes)


@app.post("/api/sessions/{session_id}/question")
def add_question(session_id: int, req: QuestionMarkRequest) -> dict[str, Any]:
    """Log a timestamped question marker with current BPM and Stress Index."""
    return storage.add_question_marker(
        session_id=session_id,
        kind=req.kind,
        question_text=req.question_text,
        bpm=_latest_state.get("bpm"),
        stress_index=_latest_state.get("stress_index"),
    )


@app.get("/api/sessions/{session_id}/report", response_class=PlainTextResponse)
def get_report(session_id: int) -> str:
    """Download a structured Markdown forensic report for a session."""
    try:
        return storage.build_markdown_report(session_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/eulerian/process", response_model=EulerianProcessResult)
async def process_eulerian_video(
    file: UploadFile = File(...),
    mode: Literal["pulse_color", "motion_amp"] = Form("pulse_color"),
    alpha: float = Form(35.0),
    freq_low_hz: float = Form(0.80),
    freq_high_hz: float = Form(2.40),
) -> EulerianProcessResult:
    """Run full MIT Eulerian Video Magnification on an uploaded video clip."""
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing video filename.")

    suffix = Path(file.filename).suffix.lower() or ".mp4"
    if suffix not in {".mp4", ".webm", ".mov", ".avi", ".mkv"}:
        raise HTTPException(status_code=400, detail="Unsupported video extension.")

    alpha = float(np.clip(alpha, 5.0, 100.0))
    raw_bytes = await file.read()
    if len(raw_bytes) > 80 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Video exceeds 80 MB local processing cap.")

    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(raw_bytes)
        tmp_path = Path(tmp.name)

    try:
        return magnify_video_file(
            input_path=tmp_path,
            output_dir=settings.eulerian_dir,
            mode=mode,
            alpha=alpha,
            freq_low_hz=freq_low_hz,
            freq_high_hz=freq_high_hz,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        tmp_path.unlink(missing_ok=True)


@app.get("/api/eulerian/files/{filename}")
def serve_eulerian_file(filename: str) -> FileResponse:
    """Serve a locally rendered Eulerian magnified video clip cleanly."""
    safe_name = Path(filename).name
    target = (settings.eulerian_dir / safe_name).resolve()
    if not target.exists() or target.parent != settings.eulerian_dir.resolve():
        raise HTTPException(status_code=404, detail="Rendered video not found.")
    media_type = "video/webm" if target.suffix == ".webm" else "video/mp4"
    return FileResponse(path=str(target), media_type=media_type, filename=safe_name)


@app.websocket("/ws/telemetry")
async def ws_telemetry(ws: WebSocket) -> None:
    """Real-time bidirectional telemetry WebSocket for POS+CHROM rPPG & Voight-Kampff v2.0."""
    await ws.accept()
    rppg = PosRppgEngine()
    analyzer = VoightKampffAnalyzer()
    baseline_saved_for: int | None = None

    try:
        while True:
            msg = await ws.receive_json()
            cmd = msg.get("cmd")
            if cmd == "calibrate":
                analyzer.start_calibration()
                baseline_saved_for = None
                await ws.send_json({"type": "ack", "cmd": "calibrate"})
                continue
            if cmd == "reset":
                rppg.reset()
                analyzer.reset()
                baseline_saved_for = None
                await ws.send_json({"type": "ack", "cmd": "reset"})
                continue

            pkt = TelemetryPacket.model_validate(msg)
            if pkt.face_detected and pkt.skin_rgb is not None:
                reading = rppg.push(
                    pkt.timestamp_ms / 1000.0,
                    pkt.skin_rgb.r,
                    pkt.skin_rgb.g,
                    pkt.skin_rgb.b,
                )
            else:
                reading = RppgReading(False, False, 0, None, None, None, 0.0, 0, None, None)

            snap = analyzer.update(pkt, reading)
            _latest_state["bpm"] = reading.bpm
            _latest_state["stress_index"] = snap.stress_index

            if (
                pkt.session_id is not None
                and analyzer.baseline.calibrated
                and baseline_saved_for != pkt.session_id
            ):
                storage.update_baseline(pkt.session_id, asdict(analyzer.baseline))
                baseline_saved_for = pkt.session_id

            if pkt.session_id is not None and snap.anomaly_triggered:
                storage.add_anomaly_event(
                    session_id=pkt.session_id,
                    stress_index=snap.stress_index,
                    bpm=reading.bpm,
                    triggers=snap.triggers,
                    subscores=snap.subscores,
                )

            await ws.send_json(
                {
                    "type": "telemetry",
                    "rppg": asdict(reading),
                    "stress": {
                        "calibrating": snap.calibrating,
                        "calibration_pct": snap.calibration_pct,
                        "calibrated": snap.calibrated,
                        "stress_index": snap.stress_index,
                        "band_label": snap.band_label,
                        "subscores": snap.subscores,
                        "blink_rate": snap.blink_rate_per_min,
                        "facial_tension": snap.facial_tension,
                        "micro_asymmetry": snap.micro_asymmetry,
                        "gaze_velocity": snap.gaze_velocity,
                        "gaze_aversion_pct": snap.gaze_aversion_pct,
                        "smile_type": snap.smile_type,
                        "affect_label": snap.affect_label,
                        "affect_scores": snap.affect_scores,
                        "micro_flash": snap.micro_flash,
                        "head_pose": snap.head_pose,
                        "triggers": snap.triggers,
                        "anomaly_triggered": snap.anomaly_triggered,
                    },
                    "baseline": asdict(analyzer.baseline),
                }
            )
    except WebSocketDisconnect:
        return


@app.websocket("/ws/eulerian")
async def ws_eulerian(ws: WebSocket) -> None:
    """Real-time live webcam MIT Eulerian temporal IIR magnification stream (split-screen)."""
    await ws.accept()
    filt = LiveEulerianFilter(alpha=30.0, mode="pulse_color", split_ratio=0.5)

    try:
        while True:
            msg = await ws.receive_json()
            if "alpha" in msg:
                filt.alpha = float(np.clip(float(msg["alpha"]), 5.0, 80.0))
            if "split" in msg:
                filt.split_ratio = float(np.clip(float(msg["split"]), 0.0, 0.95))
            if msg.get("mode") in ("pulse_color", "motion_amp"):
                new_mode: Literal["pulse_color", "motion_amp"] = msg["mode"]
                if new_mode != filt.mode:
                    filt.mode = new_mode
                    filt.reset()
            if msg.get("cmd") == "reset":
                filt.reset()
                continue
            b64 = msg.get("jpeg")
            if not b64:
                continue
            raw = base64.b64decode(b64)
            arr = np.frombuffer(raw, dtype=np.uint8)
            frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
            if frame is None:
                continue
            mag = filt.process_frame(frame)
            ok, enc = cv2.imencode(".jpg", mag, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
            if ok:
                await ws.send_json({"jpeg": base64.b64encode(enc.tobytes()).decode("ascii")})
    except WebSocketDisconnect:
        return


frontend_dir = PROJECT_ROOT / "frontend"
if frontend_dir.exists():
    app.mount("/", StaticFiles(directory=str(frontend_dir), html=True), name="frontend")
