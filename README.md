<p align="center">
  <img src="docs/scorpion_vision_banner.jpg" alt="SCORPION VISION // VOIGHT-KAMPFF v2.0" width="100%" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-v2.0-ff8c1a?style=for-the-badge" alt="Version v2.0" />
  <img src="https://img.shields.io/badge/Python-3.11%2B-22d3ee?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.11+" />
  <img src="https://img.shields.io/badge/Engine-OpenCV%20%2B%20SciPy%20%2B%20MediaPipe%20GPU-10b981?style=for-the-badge" alt="CV Engine" />
  <img src="https://img.shields.io/badge/Privacy-100%25%20Local%20Zero--Cloud-0f172a?style=for-the-badge" alt="100% Local" />
</p>

<p align="center">
  <strong>100% Local Real-Time Computer Vision, Contactless rPPG Heart-Rate, 7-Expression FACS &amp; MIT Eulerian Video Magnification Suite</strong> — engineered by <strong>KNX</strong>.
</p>

> **Honest Science Disclaimer:** Scorpion Vision extracts **real, measurable physiological &amp; behavioral signals** (contactless heart rate BPM, HRV RMSSD, breathing rate, blink dynamics, gaze aversion, 52 ARKit FACS facial Action Units, and vocal answer latency) calibrated against each subject's own 15-second resting baseline. It reports **Physiological Stress &amp; Cognitive-Load Deltas** — not pseudoscientific mind-reading.

---

## Five Real-Time Computer Vision Modes

### 1. 👁️ Voight-Kampff Mode (Live Webcam or Dropped MP4/WebM)
* **478 3D Facial Landmarks + 52 Live FACS Blendshapes + 4×4 3D Head-Pose Matrix** (`Yaw / Pitch / Roll` degrees) running on your browser GPU (`MediaPipe FaceLandmarker`).
* **Dual-Algorithm Clinical Contactless Heart Rate (`POS` + `CHROM` Dual-Lock):** Samples forehead + left/right cheek skin RGB every frame and runs **Wang et al. (IEEE TBME 2017) POS** and **De Haan &amp; Jeanne (IEEE TBME 2013) CHROM** in parallel with zero-phase `0.70–3.00 Hz` SciPy Butterworth bandpass filtering and parabolic FFT interpolation.
* **Live Cardiac &amp; Respiratory Telemetry:** `✓ DUAL-LOCK` indicator, live **PPG pulse waveform**, **48-bin Cardiac FFT Power Spectrum (`45–165 BPM`)**, **HRV RMSSD (ms)**, Signal Quality %, and **Contactless Breathing Rate (`BR/min`)**.
* **🎭 Full 7-Expression Paul Ekman FACS Classifier:** Continuous real-time scoring for **`Joy`**, **`Anger`**, **`Surprise`**, **`Fear`**, **`Disgust`**, **`Sadness`**, and **`Contempt`**.
* **Duchenne vs. Masked Smile Authenticity:** Distinguishes genuine **Duchenne smiles** (`AU12 mouthSmile` + `AU6 cheek/eyeSquint`) from **Masked / Social smiles** (`AU12` without `AU6`).
* **⚡ Sub-500ms Micro-Expression Flash Catcher:** Catches rapid facial muscle flashes (`Lip Suppression`, `Unilateral Contempt`, `Startle`, `Nose Sneer`, `Brow Furrow`) and **auto-captures live face thumbnails** into your Flash Strip.
* **Blade Runner Zoomed "VK Eye-Cam" PIP + 2D Gaze Radar Scope:** Dedicated close-up iris/eye monitor window with CRT scanlines, live iris gaze vectors, fading 2D gaze trail &amp; Gaze Aversion %.
* **📈 Live 4-Channel Question-Stamped Polygraph Strip Chart:** Synchronized scrolling pen traces (`BPM`, `Stress Delta`, `FACS Tension`, `Voice Energy`) with vertical **`Q1` / `C2`** question lines stamped live onto the chart + **SQLite session persistence** &amp; **Markdown forensic report export**.

### 2. 🔬 MIT Eulerian Video Magnification (`Live Split-Screen` + `Batch Clip Lab`)
* **Live Split-Screen Mode (`RAW | EULERIAN 30x`):** Real-time OpenCV Gaussian/Laplacian IIR temporal magnification with a draggable **Split % slider**, **Gain `8×–75×`**, and live toggle between **Pulse Color** (skin blood flow) and **Micro-Motion** (invisible vibrations).
* **Batch Clip Lab:** Drop any 3–10s MP4/WebM/MOV clip for full zero-phase SciPy Butterworth pyramid magnification (`Wu et al., SIGGRAPH 2012`) rendered and played locally.

### 3. 🧍 Kinesic Pose Mode
* **33-Point Full-Body Pose Skeleton** tracking upper-body fidget velocity and self-soothing **hand-to-face adaptor** touches.

### 4. 🤖 Terminator HUD Mode
* Live GPU **`EfficientDet-Lite0`** object detection bounding reticles with real-time class &amp; confidence readouts.

---

### 5. ORACLE · Webcam gaze experiments

Press **5**, select **8 objects** or **52 cards**, select an experiment and choose **Set up webcam**. Use a large window, even lighting and a steady head. Follow the dot through nine calibration points for objects or fifteen for cards, then eight separate checks. At least 5/8 must land on the right object or within one grid step of the target card in each direction. Changing sets requires recalibration.

**52 cards** shows the entire standard deck face up at once for 12 seconds. Shuffle deals two more full layouts for 9 seconds each. Ghost Grid scores only the blank recall period. Scores and tuning are separate for each set and experiment. The tighter spacing makes neighboring cards harder to distinguish. Random first guesses average 1.92% with cards and 12.5% with objects.

* **Natural choice** — Browse eight objects for six seconds and privately choose one.
* **Shuffle** — Keep the same choice through three arrangements. Every object moves between passes. ORACLE averages the evidence for each object across layouts.
* **Ghost Grid** — Memorize a choice, look back at the center dot, then picture the object on the empty screen. Only blank-screen gaze after a 400 ms settling period counts. No gaze is sampled during memorization.

ORACLE shows its guess immediately. Play again or optionally confirm or correct it. Only confirmed or corrected games update live accuracy. Bars show relative evidence. Random top-two guesses average 3.85% for cards and 25% for objects. Skips include rounds with weak signals or no feedback. ORACLE estimates choices from gaze.

#### Learning Lab

1. Choose **52 cards → Learning Lab → Train** and set up the webcam. Follow the outline in **Train all 52** (about 75 seconds) or use **Train 8 weak spots**. Accepted samples immediately update a shared spatial correction map. Clear and retrain this map if your camera or seating changes substantially.
2. Choose an experiment in **Experiments**. **Guided round** teaches that experiment using an outlined target. **Play and learn** runs an ordinary game. Look at the orange dot between layouts so ORACLE can estimate drift. Deck scoring spreads fixation evidence across nearby cards based on calibration error. Shuffle separates six leading candidates.
3. Confirm hits and correct misses consistently. **Analyze** shows top-k accuracy, a 10-game trend, location heatmaps, an actual-versus-guessed card matrix and recent results. Guided drills and skips don't count. Selective feedback can bias scores.
4. **Evolve** compares the deployed model with a frozen snapshot trained on earlier lessons. Each labeled game also updates a separate student using gaze timing, repeat visits, agreement between deals and nearby spatial errors. A candidate must beat the current model on both exact hits and mean reciprocal rank across 12 subsequent scored games to go live. This small-batch rule cannot guarantee improved accuracy. Models are separate per experiment. Shared guided corrections apply to both sides.

**Learn** exports the current game as JSON and offers separate resets for the game and the shared map. Scores, models, the map, up to 500 scored results and 30 comparisons per game use browser local storage under `scorpion.oracle.v1`. The latest 200 labeled deck lessons per game are stored in IndexedDB (`oracle-lessons`). Each includes calibration, deals, prediction, label, quality, fixation summaries and numeric gaze traces. Trace rows contain elapsed milliseconds, both iris positions relative to the eye corners, gaze blendshape estimates, head yaw and pitch, and projected grid position. Ghost Grid only records the blank recall trace. No audio or camera images are archived. Treat exports as personal data. Browser profiles and localhost ports have separate histories.

Press **Esc** to exit. ORACLE turns off the app microphone and reuses an existing webcam or opens its own. Only a camera opened by ORACLE is released on exit. The existing MediaPipe loader requires network access for model assets.

Run `node --test tests/*.test.mjs` with Node 22.7+ for scoring and learning tests. Run `python tests/oracle_browser.py` with Playwright and Chromium installed for a simulated-camera smoke test. Add `--deck` for 52-card games, training and export or `--sweep` for the full map, guided Ghost Grid, persistence and resets.

## 🧠 Signal Pipeline Architecture

```mermaid
flowchart LR
    CAM["Webcam / Local MP4"] --> MP["Browser GPU: MediaPipe<br/>478 Face + 52 FACS + Pose + COCO"]
    MIC["Local Mic: Web Audio<br/>Pitch Hz · Jitter · Latency"] --> WS["WebSocket<br/>ws://127.0.0.1:8765"]
    MP --> WS
    WS --> RPPG["Python SciPy Engine<br/>POS + CHROM rPPG · FFT · HRV · BR/m"]
    WS --> VK["Voight-Kampff Analyzer<br/>15s Baseline · 7-Emotion FACS · Duchenne"]
    CAM --> EUL["OpenCV + SciPy<br/>MIT Eulerian Pyramids"]
    RPPG --> HUD["Voight-Kampff Dark-Glass HUD<br/>Eye-Cam · Polygraph · Gaze Radar"]
    VK --> HUD
    VK --> DB[("SQLite Session DB<br/>+ Markdown Reports")]
```

---

## 🚀 Quick Start (Windows PowerShell)

```powershell
# 1. Clone the repo
git clone https://github.com/knoxy4/scorpion-vision.git
cd scorpion-vision

# 2. Install Python dependencies (Python 3.11+ recommended)
pip install -r requirements.txt

# 3. Launch locally on bare metal (checks port 8765 automatically)
.\start_vision.ps1
```

Open **http://127.0.0.1:8765** in Chrome or Edge — click **`▶ Start Webcam`** (or drag &amp; drop any `.mp4` / `.webm` video clip straight onto the viewport!).

### Operator Hotkeys
| Key | Action |
| :--- | :--- |
| `1` – `4` | Switch Mode (`Voight-Kampff` / `Eulerian Split` / `Kinesic Pose` / `Terminator HUD`) |
| `5` | Open ORACLE gaze experiments |
| `C` | Start 15-second personal resting baseline calibration |
| `M` | Toggle live microphone voice stress &amp; answer-onset latency |
| `Q` | Focus Question Marker (`Enter` stamps vertical line on live polygraph + logs to SQLite) |

---

## 📁 Project Structure

```text
scorpion-vision/
├── backend/
│   ├── config.py          # Strict localhost CORS & .env settings
│   ├── models.py          # Pydantic v2 telemetry & API schemas
│   ├── rppg_engine.py     # Dual POS + CHROM rPPG, 48-bin FFT spectrum, HRV RMSSD & breathing rate
│   ├── stress_analyzer.py # 15s baseline, 7-emotion FACS, Duchenne smile & micro-flash engine
│   ├── eulerian_mag.py    # MIT Eulerian Video Magnification (live split-screen IIR + batch lab)
│   ├── storage.py         # Local SQLite session, question-marker & Markdown report persistence
│   └── main.py            # FastAPI REST + WebSocket server + CUDA GPU detection + static HUD
├── frontend/
│   ├── index.html         # Dark-glass Voight-Kampff tactical HUD
│   ├── styles.css         # Amber/cyan holographic cockpit styling
│   └── js/                # Modular MediaPipe GPU, Web Audio, Canvas renderers & reactive store
├── docs/                  # Custom GitHub banner assets
├── requirements.txt
└── start_vision.ps1       # Bare-metal Windows PowerShell launcher
```

## 🔒 100% Local Privacy
Every webcam frame, video file, microphone sample, and SQLite session log stays strictly on `127.0.0.1` — zero cloud telemetry, zero external uploads.
