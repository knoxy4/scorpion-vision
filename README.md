<p align="center">
  <img src="docs/scorpion_vision_banner.jpg" alt="SCORPION VISION // VOIGHT-KAMPFF v2.0" width="100%" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-v2.0-ff8c1a?style=for-the-badge" alt="Version v2.0" />
  <img src="https://img.shields.io/badge/Python-3.11%2B-22d3ee?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.11+" />
  <img src="https://img.shields.io/badge/Engine-OpenCV%20%2B%20SciPy%20%2B%20MediaPipe%20GPU-10b981?style=for-the-badge" alt="CV Engine" />
</p>

# Scorpion Vision

Scorpion Vision is a local computer vision lab by **KNX**. Use a webcam to explore gaze, facial movement and pulse estimates, or load a video to magnify subtle changes in motion and color.

**Press 6 to open [THE VAULT](#the-vault).** Explore five webcam experiments, from visual recall to predicting movement half a second ahead. Build a timed study with the Experiment Creator.

**Press 5 to try ORACLE.** Pick a card from a full deck on screen. ORACLE watches your gaze, reveals its guess, then learns from your feedback. No dedicated eye tracker or wearable is required.

[Quick start](#quick-start) · [THE VAULT](#the-vault) · [ORACLE](#oracle) · [Learning Lab](#learning-lab) · [Data and privacy](#data-and-privacy) · [Tests](#tests)

![ORACLE showing all 52 playing cards face up with a gap for central fixation](docs/oracle-deck.png)

## Quick start

Use Python 3.11 or newer, Git, and Chrome or Edge with hardware acceleration. In Windows PowerShell, run the following commands.

```powershell
git clone https://github.com/knoxy4/scorpion-vision.git
cd scorpion-vision
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
.\start_vision.ps1
```

Open [127.0.0.1:8765](http://127.0.0.1:8765). The browser downloads MediaPipe and model assets on first use. If you prefer to launch without the PowerShell scripts, run the virtual environment's Python directly after creating it.

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8765
```

## Six modes

| Key | Mode | What you can do |
| --- | --- | --- |
| `1` | Voight-Kampff | Inspect 478 facial landmarks, 52 blendshapes, head pose, blink and gaze traces. Compare POS and CHROM pulse estimates, view the spectrum and mark questions on a synchronized timeline. |
| `2` | Eulerian Split | Compare raw and magnified video side by side. Adjust gain and frequency to explore pulse color or small movements. Process short clips in the batch lab. |
| `3` | Kinesic Pose | Track 33 body landmarks, upper-body movement and wrist proximity to the face. |
| `4` | Terminator HUD | Detect objects with EfficientDet-Lite0 and display class labels and confidence scores. |
| `5` | ORACLE | Play three gaze experiments using eight objects or all 52 cards. Train a personal card model in the Learning Lab. |
| `6` | THE VAULT | Explore memory, mental imagery, anticipation and movement, or design a custom choice study. |

For modes 1–4, select **Start Webcam** or drop an MP4 or WebM file onto the viewport. In Voight-Kampff, use `C` for the 15-second baseline, `M` for the microphone and `Q` to mark a question. Sessions can be exported as Markdown.

> **Measurement limits**
> Pulse, breathing and variability readings are experimental estimates. Facial labels and stress scores use heuristics. They cannot establish a person's feelings, honesty or medical condition. ORACLE estimates choices from observable eye movements. It cannot read private thoughts.

## THE VAULT

Press **6**, select **Calibrate webcam** and follow 15 dots and eight checks. Keep the window size and camera position fixed. Press **Esc** to leave. The experiments test hypotheses about visible behavior. Above-chance results can reflect deliberate signaling or predictable choices.

![The Vault menu with five webcam experiments and the Experiment Creator](docs/vault.png)

| Study | What to try |
| --- | --- |
| Memory Projector | Study a local picture for eight seconds. Picture it on the blank screen. Compare viewing and recall heatmaps over 54 screen regions. Overlap measures gaze location only. |
| Mental Geometry | Imagine a circle, triangle, square or star without deliberately tracing. Label each attempt. After all four shapes have examples, a nearest-neighbor model guesses before you label the next round. |
| Rock Paper Scissors | Keep your hand out of frame until the prediction locks. Show your throw and confirm or correct the hand tracker. Random warm-ups continue until all three moves have labels. The hand model downloads on first use. |
| Invisible Keyboard | Study the letter grid, then look at a remembered letter location after the grid disappears. Compose text one letter at a time. |
| Digital Doppelgänger | Move slowly for 20 seconds. The orange face uses a 500 ms linear motion forecast. Compare its nose-position error with a stationary forecast. |
| Experiment Creator | Save timed protocols with 2–16 text or symbol targets, adjustable viewing and recall durations, randomized or fixed layouts and up to 50 rounds. Optionally log blink counts, head yaw range and brow movement. Positive recall durations restrict scoring to blank-screen measurements. |

**Results** reports scored predictions, approximate 95% Wilson intervals, uniform chance and a baseline that picks the most frequent past choice with random tie breaks. Warm-ups are excluded. Repeated trials are dependent and small samples can mislead. The browser stores up to 500 results, 30 protocols and 300 numeric examples per trained classifier under `scorpion.vault.v1`. Results include estimated keyboard characters. Export or clear them from Results. Selected picture files and camera frames are not saved.

### Try a custom recall study

1. Open **Experiment Creator**. Enter a name and four targets such as `A♠, K♥, Q♣, J♦`.
2. Set viewing to 6 seconds, recall to 5 seconds and rounds to 10. Leave **Randomize each layout** on. Select **Save protocol**, then **Begin**.
3. Choose a card privately. Return to the dot, then picture your card on the blank screen. After the prediction, select the card you chose.
4. Repeat under a different name with recall set to 0. This time the model uses gaze while the cards are visible. Compare both runs in **Results**. With four targets a uniform random guess has a 25% chance of success.

Use distinct names for different protocols with the same number of targets. The results summary groups custom studies by name and target count.

## ORACLE

1. Press **5**. Choose **52 cards** or **8 objects**, select an experiment and click **Set up webcam**. Allow camera access.
2. Maximize the window before starting. Face an even light source, keep your head steady and follow the orange dot. Cards use 15 calibration points and objects use nine. Both finish with eight checks.
3. Start the experiment. Pick one item privately and keep that choice throughout the round. Look back at the orange dot between layouts.
4. ORACLE reveals its guess immediately. Select **Correct**, choose **I chose something else** and identify your item, or play again without feedback. Press `Esc` to exit.

| Experiment | 52 cards | 8 objects |
| --- | --- | --- |
| **Natural choice** | Browse all 52 face-up cards for 12 seconds. | Browse the eight objects for 6 seconds. |
| **Shuffle** | Keep the same card through three deals lasting 12, 9 and 9 seconds. Each new deal spreads the six leading candidates apart. | Follow the same object through three layouts lasting 6, 4 and 4 seconds. |
| **Ghost Grid** | Memorize a card for 12 seconds. Return to the dot, then picture the card on the empty screen. | Memorize an object for 6 seconds and follow the same recall procedure. |

Ghost Grid takes no gaze samples during memorization. It scores only the 5-second blank interval after discarding the first 400 ms for settling. The center dot helps estimate drift.

**Calibration is a location check.** At least five checks must land on the correct object or within one grid step of the target card on each axis. This threshold allows neighboring cards. It does not predict your exact-card accuracy. Resizing the window or switching sets requires fresh calibration.

## Learning Lab

Select **5 → 52 cards → Learning Lab**. Start with **Train all 52**, then repeat the drill to compare raw and corrected tracking on fresh fixations.

![Learning Lab showing a simulated training pass over all 52 positions](docs/oracle-training.png)

*The screenshots use simulated webcam input. The map shows accepted samples per position. A full map does not mean 52 correct guesses.*

| Tab | How to use it |
| --- | --- |
| **Train** | Follow the outline for about 75 seconds to map every card position, or choose **Train 8 weak spots**. Accepted samples immediately update the estimated local gaze offsets shared by all three card experiments. Use **Guided round** for an automatically labeled practice trial. |
| **Learn** | Export the selected game's local lessons as JSON, reset its history and models, or clear the shared position map separately. |
| **Analyze** | Review exact and top-3, top-5 and top-10 results, trends in groups of ten games, position heatmaps, a card confusion matrix and recent guesses. |
| **Evolve** | Compare signal weights and see how a candidate model performs against the live version on subsequent games. |

### How corrections work

ORACLE estimates continuous gaze positions from both irises, eye movement signals and head pose. The card scorer distributes evidence across nearby locations according to calibration error. It weighs total time, longest fixation, visits, early and late attention, and agreement between deals. The bars show relative evidence, not calibrated probabilities.

Every confirmed or corrected game and guided round trains a separate model for that experiment. ORACLE freezes a candidate and tests it against the live model on **12 subsequent scored games**. It promotes the candidate only if it gets more exact hits **and** a higher mean reciprocal rank, which rewards placing your choice near the top. Guided rounds train the model but do not count in the comparison.

### Reading the results

| Set | Random first guess | Random top two |
| --- | ---: | ---: |
| 52 cards | 1.92% | 3.85% |
| 8 objects | 12.5% | 25% |

Confirm hits and misses consistently. Only labeled live games count toward accuracy. Skips include rounds with weak tracking or no feedback. A 12-game comparison is noisy, and the automated tests do not establish real webcam accuracy. Check performance across multiple sessions.

If ORACLE often skips a round, keep both eyes visible, reduce glare and look directly at the dot between layouts. After moving the camera or changing your seating position, recalibrate and consider clearing and retraining the shared map.

## Data and privacy

The launcher binds FastAPI to `127.0.0.1`. Video analysis runs in the browser and local Python process. ORACLE's prediction and learning run in the browser. The frontend requests external assets from jsDelivr, Google-hosted MediaPipe models and Google Fonts. A fresh installation needs network access.

| Location | Contents |
| --- | --- |
| Browser local storage · `scorpion.oracle.v1` | Scores, models, shared position map, up to 500 recent scored results and 30 model comparisons per card experiment. |
| Browser IndexedDB · `oracle-lessons` | Latest 200 labeled lessons per card experiment, including deals, labels, predictions, numeric eye and head measurements, calibration, timing and fixation summaries. No camera images or audio are archived here. |
| Local `data/` directory | SQLite session records and rendered Eulerian clips. Git ignores this directory. |

Use the same browser profile, hostname and port to keep using your training history. Treat exported JSON as personal data. Resetting one card experiment leaves the shared position map intact. ORACLE turns off the app microphone, reuses an existing webcam if available and releases any camera it opened itself when you exit.

## Tests

The scoring and learning tests require Node.js 22.7 or newer. Browser tests use Python Playwright, Chromium and simulated gaze. They do not need access to your physical webcam.

```powershell
node --test tests/oracle.test.mjs tests/learning.test.mjs tests/vault.test.mjs
python -m pip install playwright
python -m playwright install chromium
python tests/oracle_browser.py
python tests/oracle_browser.py --deck
python tests/oracle_browser.py --sweep
python tests/vault_browser.py
```

The default browser test covers the three object experiments. `--deck` covers the 52-card modes, practice and export. `--sweep` checks all 52 positions, guided Ghost Grid, reload persistence and resets.

## Source guide

- [Vault experiments and creator](frontend/js/vault.js), [prediction models](frontend/js/vault_model.js) and [simulated walkthrough](tests/vault_browser.py)
- [Webcam and vision engine](frontend/js/vision_engine.js) and [HUD controller](frontend/js/app.js)
- [ORACLE experiments](frontend/js/oracle.js), [calibration](frontend/js/oracle_model.js) and [learning algorithms](frontend/js/oracle_learning.js)
- [Learning Lab interface](frontend/js/oracle_lab.js) and [local archive](frontend/js/oracle_archive.js)
- [FastAPI server](backend/main.py), [pulse estimation](backend/rppg_engine.py), [behavioral scoring](backend/stress_analyzer.py) and [video magnification](backend/eulerian_mag.py)
