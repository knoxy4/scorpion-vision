# 👁️ SCORPION VISION // VOIGHT-KAMPFF v2.0

**100% Local Real-Time Computer Vision, Contactless rPPG Heart-Rate, 7-Expression FACS & MIT Eulerian Video Magnification Suite** — engineered by **KNX**.

> **Scientific Framing:** Scorpion Vision measures real, observable physiological and behavioral signals (heart rate BPM, HRV RMSSD, breathing rate, blink rate, gaze aversion, 52 ARKit FACS facial muscle channels, and vocal latency) calibrated against each subject's own 15-second resting baseline. It reports **Physiological Stress & Cognitive-Load Deltas** — not pseudoscientific mind-reading.

---

## ⚡ Features

### 1. 👁️ Voight-Kampff Mode (Live Webcam or Dropped Video)
* **478 3D Facial Landmarks + 52 Live FACS Blendshapes** running on browser GPU (`MediaPipe FaceLandmarker`).
* **Dual-Algorithm Clinical Contactless Heart Rate (`POS` + `CHROM`):** Extracts forehead & cheek skin RGB every frame and runs both Wang et al. (2017) **POS** and De Haan & Jeanne (2013) **CHROM** projections with zero-phase `0.70–3.00 Hz` SciPy Butterworth bandpass filtering and parabolic FFT interpolation.
* **Live Cardiac Telemetry:** Dual-Lock BPM indicator, live **PPG pulse waveform**, **48-bin Cardiac FFT Power Spectrum (`45–165 BPM`)**, **HRV RMSSD (ms)**, and **Contactless Breathing Rate (`BR/min`)**.
* **🎭 Full 7-Expression Paul Ekman FACS Classifier:** Continuous real-time scoring for `Joy`, `Anger`, `Surprise`, `Fear`, `Disgust`, `Sadness`, and `Contempt`.
* **Genuine vs. Masked Smile Detector:** Distinguishes real **Duchenne smiles** (`AU12 mouthSmile` + `AU6 cheek/eyeSquint`) from **Masked / Social smiles**.
* **⚡ Sub-500ms Micro-Expression Flash Catcher:** Detects rapid facial muscle flashes (`Lip Suppression`, `Unilateral Contempt`, `Startle`, `Nose Sneer`, `Brow Furrow`) and auto-captures frame thumbnails.
* **Blade Runner Zoomed "VK Eye-Cam" PIP + 2D Gaze Radar + 3D Head Pose (`Yaw / Pitch / Roll`)**.
* **📈 Live 4-Channel Question-Stamped Polygraph Strip Chart** (`BPM`, `Stress Delta`, `FACS Tension`, `Voice Energy`) + **SQLite Session Persistence** + **Markdown Forensic Report Export**.

### 2. 🔬 MIT Eulerian Video Magnification (Live Split-Screen + Batch Clip Lab)
* **Live Mode (`Eulerian Split`):** Real-time OpenCV Gaussian/Laplacian IIR temporal magnification with a **RAW | EULERIAN** side-by-side split slider (`8×–75×` gain) and toggle between **Pulse Color** (skin blood flow) and **Micro-Motion** (invisible vibrations).
* **Batch Clip Lab:** Upload any 3–10s MP4/WebM clip for full zero-phase SciPy Butterworth pyramid magnification rendered locally.

### 3. 🧍 Kinesic Pose & 🤖 Terminator HUD
* **33-Point Full-Body Pose Skeleton** with fidget velocity & hand-to-face self-soothing adaptor detection.
* **Real-Time COCO Object Detection** bounding reticles (`EfficientDet-Lite0`).

---

## 🚀 Quick Start (Windows / PowerShell)

```powershell
# 1. Install dependencies (Python 3.11+ recommended)
pip install -r requirements.txt

# 2. Launch locally on bare metal (checks port 8765 automatically)
.\start_vision.ps1
```

Then open **http://127.0.0.1:8765** in Chrome or Edge.

### Operator Hotkeys
| Key | Action |
| :--- | :--- |
| `1` – `4` | Switch Mode (`Voight-Kampff` / `Eulerian Split` / `Kinesic Pose` / `Terminator HUD`) |
| `C` | Start 15-second personal resting baseline calibration |
| `M` | Toggle live microphone voice stress & answer-latency tracking |
| `Q` | Focus Question Marker box (`Enter` stamps vertical line on live polygraph) |

---

## 🏗️ Architecture

```text
backend/
├── config.py          # Strict localhost CORS & .env settings
├── models.py          # Pydantic v2 telemetry & API schemas
├── rppg_engine.py     # Dual POS + CHROM rPPG, FFT spectrum, HRV RMSSD & respiration
├── stress_analyzer.py # 15s baseline calibration, 7-emotion FACS, Duchenne & micro-flash engine
├── eulerian_mag.py    # MIT Eulerian Video Magnification (live IIR split-screen + batch lab)
├── storage.py         # Local SQLite session, question-marker & Markdown report persistence
└── main.py            # FastAPI REST + WebSocket server + static HUD host
frontend/
├── index.html         # Dark-glass Voight-Kampff tactical HUD
├── styles.css         # Amber/cyan holographic cockpit styling
└── js/                # Modular MediaPipe GPU, Web Audio, Canvas renderers & reactive store
```

## Privacy
All video, webcam, microphone, and SQLite session data stay **100% on `127.0.0.1`** — nothing is ever uploaded to any external server.
