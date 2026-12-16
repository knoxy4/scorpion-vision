# SCORPION VISION // VOIGHT-KAMPFF — Implementation Plan

## Objective
Build a **100% local, zero-cloud, real-time Computer Vision & Physiological Signal Intelligence Suite** combining:
1. **Python FastAPI + OpenCV 5 + SciPy 1.18 + SQLite Backend** (`backend/`)
2. **Dark-Glass Tactical Web HUD** (`frontend/`) powered by **MediaPipe GPU Vision Tasks** (`FaceLandmarker` 478 landmarks + 52 real-time FACS blendshapes, `PoseLandmarker` 33-point body language, `ObjectDetector` Terminator Vision) + **Web Audio Voice Stress / Answer-Latency Analyzer**.

## Honest Scientific Framing
All UI copy and forensic exports explicitly distinguish **measured physiological & behavioral signals** (heart rate BPM, HRV RMSSD, blink rate, gaze shift velocity, facial Action Unit deltas, vocal pitch jitter, answer latency) from pseudoscientific "mind-reading." The **Voight-Kampff Stress / Cognitive-Load Delta Index (0–100)** is strictly computed as a calibrated z-score / weighted delta against each subject's own 15-second resting baseline.

## Modular Architecture

```text
C:\Users\KNX\.gemini\antigravity\scratch\scorpion-vision\
├── implementation_plan.md
├── pyproject.toml                  # Ruff strict lint & formatting config
├── .env.example                    # Local host/port & CORS allowlist config
├── start_vision.ps1                # Bare-metal PowerShell launcher (port check + Uvicorn)
├── backend/
│   ├── __init__.py
│   ├── config.py                   # Strict env & CORS settings
│   ├── models.py                   # Pydantic v2 telemetry & API schemas
│   ├── rppg_engine.py              # Peer-reviewed POS (Plane-Orthogonal-to-Skin) rPPG + FFT BPM + HRV RMSSD
│   ├── stress_analyzer.py          # Baseline calibration + Voight-Kampff multi-modal stress delta scorer
│   ├── eulerian_mag.py             # Real MIT Eulerian Video Magnification (OpenCV Gaussian pyramid + SciPy IIR)
│   ├── storage.py                  # SQLite session, question-marker & anomaly event persistence
│   └── main.py                     # FastAPI REST + WebSocket telemetry server + static HUD host
└── frontend/
    ├── index.html                  # Sleek Elite-Dangerous Amber / Blade-Runner Voight-Kampff HUD
    ├── styles.css                  # Glassmorphism, custom variables, scanlines, responsive multi-monitor grid
    └── js/
        ├── store.js                # Single-source-of-truth reactive state store
        ├── vision_engine.js        # MediaPipe GPU Face (478pt + 52 blendshapes), Pose (33pt), Object (COCO)
        ├── audio_stress.js         # Web Audio FFT pitch Hz, jitter, dB energy & question-answer latency
        ├── hud_renderer.js         # Tactical wireframe overlay, gaze vectors, forehead rPPG box, ECG sparkline
        └── app.js                  # Main controller, WebSocket bridge, Video-File drop & Eulerian Lab UI
```

## Verification Plan
1. Run `ruff check` on `backend/` with zero errors/warnings.
2. Run an automated synthetic signal verification against `rppg_engine.py` (injecting a known 72.0 BPM sine-wave RGB skin pulse + noise to confirm POS rPPG recovers `72 ± 1.5 BPM` and valid SNR).
3. Run an automated `eulerian_mag.py` verification on a synthetic OpenCV test video clip to confirm end-to-end pyramid magnification produces a playable output video.
4. Check port `8765`, boot `start_vision.ps1`, and verify live HTTP health, SQLite persistence, and WebSocket telemetry stream.
