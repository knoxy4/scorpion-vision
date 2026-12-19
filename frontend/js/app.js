/**
 * @file app.js
 * @description Scorpion Vision v2.0 main controller: GPU Face/Pose/Object vision,
 * VK Eye-Cam PIP, 4-Channel Question-Stamped Polygraph, 7-Emotion FACS + Duchenne Smile,
 * Micro-Expression Flash Snapshots, Gaze Radar, Split-Screen Eulerian & Audio SFX.
 */

import { AudioStressAnalyzer } from './audio_stress.js';
import {
  renderCardiacSpectrum,
  renderEyeCam,
  renderGazeRadar,
  renderHudOverlay,
  renderPolygraphStrip,
  renderPulseWaveform,
} from './hud_renderer.js';
import { store } from './store.js';
import { ScorpionVisionEngine } from './vision_engine.js';
import { createOracle } from './oracle.js';

const $ = (id) => document.getElementById(id);

const vision = new ScorpionVisionEngine();
const oracle = createOracle(vision, $('srcVideo'));
const audio = new AudioStressAnalyzer();

let telemetryWs = null;
let eulerianWs = null;
let rafId = 0;
let lastFrameTs = 0;
let lastEulerianSendTs = 0;
let eulerianBusy = false;
let flashTimer = 0;
let qCounter = 0;

/** Rolling 180-sample polygraph history + stamped question markers */
const polyHistory = [];
const polyMarkers = [];
const gazeTrail = [];

const eulerianSendCanvas = document.createElement('canvas');
eulerianSendCanvas.width = 480;
eulerianSendCanvas.height = 270;
const eulerianSendCtx = eulerianSendCanvas.getContext('2d');

const snapCanvas = document.createElement('canvas');
snapCanvas.width = 160;
snapCanvas.height = 90;
const snapCtx = snapCanvas.getContext('2d');

/** Optional subtle Web Audio synth blip for micro-flashes and high-stress anomalies. */
let sfxCtx = null;
function playPing(freq = 880, dur = 0.06) {
  if (!store.get().sfxEnabled) return;
  try {
    if (!sfxCtx) sfxCtx = new AudioContext();
    const osc = sfxCtx.createOscillator();
    const gain = sfxCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.06, sfxCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, sfxCtx.currentTime + dur);
    osc.connect(gain);
    gain.connect(sfxCtx.destination);
    osc.start();
    osc.stop(sfxCtx.currentTime + dur);
  } catch { /* audio autoplay blocked until gesture */ }
}

/** Fetch hardware GPU / OpenCV badge from local Python engine. */
async function fetchHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    $('gpuBadge').textContent = `GPU: ${data.gpu || 'LOCAL'}`;
  } catch {
    $('gpuBadge').textContent = 'GPU: OFFLINE';
  }
}

function pushLog(text, kind = 'normal') {
  const box = $('eventLog');
  if (box.firstElementChild?.classList.contains('muted')) box.innerHTML = '';
  const div = document.createElement('div');
  div.className = `ev-line ${kind}`;
  div.textContent = `[${new Date().toLocaleTimeString()}] ${text}`;
  box.prepend(div);
  while (box.children.length > 45) box.lastElementChild.remove();
}

/** Capture a thumbnail snapshot of the video frame when a sub-500ms micro-flash fires. */
function captureFlashThumbnail(label) {
  const video = $('srcVideo');
  if (video.readyState < 2) return;
  snapCtx.drawImage(video, 0, 0, snapCanvas.width, snapCanvas.height);
  const url = snapCanvas.toDataURL('image/jpeg', 0.72);
  const strip = $('flashStrip');
  if (strip.firstElementChild?.classList.contains('muted')) strip.innerHTML = '';

  const card = document.createElement('div');
  card.className = 'flash-thumb';
  const img = document.createElement('img');
  img.src = url;
  const cap = document.createElement('span');
  cap.textContent = label.replace('MICRO-FLASH: ', '');
  card.title = `${new Date().toLocaleTimeString()} — ${label}`;
  card.append(img, cap);
  strip.prepend(card);
  while (strip.children.length > 8) strip.lastElementChild.remove();

  // Flash floating banner on viewport
  const banner = $('flashBanner');
  banner.textContent = `⚡ ${label}`;
  banner.hidden = false;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { banner.hidden = true; }, 1600);
  playPing(1280, 0.08);
}

function connectTelemetryWs() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  telemetryWs = new WebSocket(`${proto}://${location.host}/ws/telemetry`);
  telemetryWs.onopen = () => {
    store.set({ wsConnected: true });
    $('wsBadge').textContent = 'PY ENGINE ONLINE';
    $('wsBadge').className = 'status-dot online';
  };
  telemetryWs.onclose = () => {
    store.set({ wsConnected: false });
    $('wsBadge').textContent = 'WS RECONNECTING...';
    $('wsBadge').className = 'status-dot offline';
    setTimeout(connectTelemetryWs, 2000);
  };
  telemetryWs.onmessage = (evt) => {
    const msg = JSON.parse(evt.data);
    if (msg.type === 'telemetry') {
      const st = store.get();
      store.set({ rppg: msg.rppg, stress: msg.stress });

      // Append to rolling 4-channel polygraph strip chart
      const bpmNorm = msg.rppg.bpm ? Math.max(0, Math.min(1, (msg.rppg.bpm - 48) / 82)) : 0.35;
      const voiceNorm = Math.max(0, Math.min(1, (st.audio.db + 70) / 55));
      polyHistory.push({
        bpmNorm,
        stressNorm: msg.stress.stress_index / 100,
        tensionNorm: Math.min(1, msg.stress.facial_tension * 1.4),
        voiceNorm,
      });
      if (polyHistory.length > 200) {
        polyHistory.shift();
        for (const m of polyMarkers) m.idx--;
        while (polyMarkers.length && polyMarkers[0].idx < 0) polyMarkers.shift();
      }
      renderPolygraphStrip($('polyCanvas'), polyHistory, polyMarkers);

      if (msg.stress.micro_flash) {
        captureFlashThumbnail(msg.stress.micro_flash);
        pushLog(msg.stress.micro_flash, 'alert');
      }
      if (msg.stress.anomaly_triggered) {
        const why = msg.stress.triggers.join(' · ') || 'Composite spike';
        pushLog(`SPIKE ${msg.stress.stress_index} | ${why}`, 'alert');
        playPing(620, 0.12);
      }
    }
  };
}

function ensureEulerianWs() {
  if (eulerianWs && eulerianWs.readyState <= 1) return;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  eulerianWs = new WebSocket(`${proto}://${location.host}/ws/eulerian`);
  eulerianWs.onmessage = (evt) => {
    eulerianBusy = false;
    const msg = JSON.parse(evt.data);
    if (msg.jpeg && store.get().mode === 'eulerian') {
      $('eulerianImg').src = `data:image/jpeg;base64,${msg.jpeg}`;
    }
  };
  eulerianWs.onclose = () => { eulerianBusy = false; };
}

async function startWebcam() {
  const video = $('srcVideo');
  stopCurrentVideo();
  $('sourceLabel').textContent = 'INITIALIZING GPU VISION + CAMERA...';
  await vision.init((m) => { $('sourceLabel').textContent = m; });

  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
  $('idleOverlay').hidden = true;
  $('btnCalibrate').disabled = false;
  $('sourceLabel').textContent = 'LIVE WEBCAM (HD LOCAL)';
  store.set({ sourceActive: true, sourceType: 'webcam' });
  startLoop();
}

async function loadVideoFile(file) {
  const video = $('srcVideo');
  stopCurrentVideo();
  $('sourceLabel').textContent = 'LOADING GPU VISION + VIDEO...';
  await vision.init((m) => { $('sourceLabel').textContent = m; });

  video.srcObject = null;
  video.src = URL.createObjectURL(file);
  video.loop = true;
  await video.play();
  $('idleOverlay').hidden = true;
  $('btnCalibrate').disabled = false;
  $('sourceLabel').textContent = `VIDEO: ${file.name}`;
  store.set({ sourceActive: true, sourceType: 'video' });
  startLoop();
}

function stopCurrentVideo() {
  cancelAnimationFrame(rafId);
  const video = $('srcVideo');
  if (video.srcObject) {
    video.srcObject.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  }
  if (video.src) {
    URL.revokeObjectURL(video.src);
    video.removeAttribute('src');
  }
  polyHistory.length = 0;
  polyMarkers.length = 0;
  gazeTrail.length = 0;
  if (telemetryWs?.readyState === 1) telemetryWs.send(JSON.stringify({ cmd: 'reset' }));
}

function startLoop() {
  cancelAnimationFrame(rafId);
  const video = $('srcVideo');
  const canvas = $('hudCanvas');

  const tick = (now) => {
    rafId = requestAnimationFrame(tick);
    if (oracle.open || video.readyState < 2) return;

    const dt = lastFrameTs ? now - lastFrameTs : 33;
    lastFrameTs = now;
    const fps = Math.round(1000 / Math.max(dt, 1));
    const st = store.get();

    // Mode 2: Live Split-Screen MIT Eulerian Video Magnification
    if (st.mode === 'eulerian') {
      ensureEulerianWs();
      $('eyeCamPip').hidden = true;
      if (eulerianWs?.readyState === 1 && !eulerianBusy && now - lastEulerianSendTs >= 40) {
        lastEulerianSendTs = now;
        eulerianBusy = true;
        eulerianSendCtx.drawImage(video, 0, 0, eulerianSendCanvas.width, eulerianSendCanvas.height);
        const dataUrl = eulerianSendCanvas.toDataURL('image/jpeg', 0.78);
        eulerianWs.send(JSON.stringify({
          jpeg: dataUrl.split(',')[1],
          alpha: Number($('alphaSlider').value),
          split: Number($('splitSlider').value) / 100,
          mode: $('liveEulerianMode').value,
        }));
      }
      $('fpsBadge').textContent = `${fps} FPS`;
      return;
    }

    const analysis = vision.analyzeFrame(video, now, st.mode);
    const aud = audio.sample();

    let answerLatencyMs = null;
    if (aud.speechStarted && st.lastQuestionTs) {
      answerLatencyMs = performance.now() - st.lastQuestionTs;
      store.set({ lastQuestionTs: null });
      pushLog(`Answer onset latency: ${(answerLatencyMs / 1000).toFixed(2)}s`, 'q');
    }

    renderHudOverlay(canvas, video, analysis, {
      showMesh: $('chkMesh').checked,
      showRoi: $('chkRoi').checked,
      showGaze: $('chkGaze').checked,
      stressIndex: st.stress.stress_index,
      bpm: st.rppg.bpm,
      affectLabel: st.stress.affect_label,
      mode: st.mode,
    });

    // Render Blade Runner Zoomed Eye-Cam PIP
    const hasFace = Boolean(analysis.face?.faceLandmarks?.length);
    const showPip = $('chkEyeCam').checked && hasFace && (st.mode === 'voight' || st.mode === 'pose');
    $('eyeCamPip').hidden = !showPip;
    if (showPip) {
      renderEyeCam($('eyeCamCanvas'), video, analysis.face.faceLandmarks[0], analysis.gazeX, analysis.gazeY);
      $('eyeSmileTag').textContent = st.stress.affect_label;
    }

    // Update 2D Gaze Radar trail
    if (hasFace) {
      gazeTrail.push({ x: analysis.gazeX, y: analysis.gazeY });
      if (gazeTrail.length > 26) gazeTrail.shift();
      renderGazeRadar($('gazeCanvas'), gazeTrail);
    }

    if (telemetryWs?.readyState === 1) {
      telemetryWs.send(JSON.stringify({
        timestamp_ms: now,
        face_detected: hasFace,
        skin_rgb: analysis.skinRgb,
        blendshapes: analysis.blendshapes,
        gaze_x: analysis.gazeX,
        gaze_y: analysis.gazeY,
        head_yaw: analysis.headYaw,
        head_pitch: analysis.headPitch,
        head_roll: analysis.headRoll,
        blink_active: analysis.blinkActive,
        body_fidget: analysis.bodyFidget,
        hand_to_face: analysis.handToFace,
        audio_db: aud.db,
        audio_pitch_hz: aud.pitchHz,
        audio_jitter: aud.jitter,
        answer_latency_ms: answerLatencyMs,
        session_id: st.sessionId,
      }));
    }

    store.set({
      fps,
      blendshapes: analysis.blendshapes,
      audio: aud,
      gaze: { x: analysis.gazeX, y: analysis.gazeY },
    });
  };

  rafId = requestAnimationFrame(tick);
}

function renderTelemetryUi(st) {
  $('fpsBadge').textContent = `${st.fps} FPS`;
  const hp = st.stress.head_pose || { yaw: 0, pitch: 0, roll: 0 };
  $('poseAnglesBadge').textContent = `YAW ${hp.yaw}° · PIT ${hp.pitch}° · ROL ${hp.roll}°`;

  $('stressScore').textContent = st.stress.stress_index.toFixed(1);
  $('kpiBpm').textContent = st.rppg.bpm ? `${st.rppg.bpm} BPM` : `${st.rppg.buffer_pct}%`;
  $('kpiBreath').textContent = st.rppg.breath_rpm ? `${st.rppg.breath_rpm} /m` : '-- /m';
  $('kpiHrv').textContent = st.rppg.hrv_rmssd_ms ? `${st.rppg.hrv_rmssd_ms} ms` : '-- ms';
  $('kpiBlink').textContent = `${st.stress.blink_rate}/m · ${st.rppg.quality_pct}%`;

  const bp = $('bandLabel');
  bp.textContent = st.stress.band_label;
  bp.className = 'band-pill ' + (
    st.stress.stress_index >= 65 ? 'high' : st.stress.stress_index >= 38 ? 'elevated' : 'nominal'
  );

  $('calibOverlay').hidden = !st.stress.calibrating;
  if (st.stress.calibrating) {
    $('calibFill').style.width = `${st.stress.calibration_pct}%`;
    $('calibPct').textContent = `${st.stress.calibration_pct}%`;
  }

  $('rppgStatus').textContent = st.rppg.ready
    ? `POS ${st.rppg.pos_bpm} · CHROM ${st.rppg.chrom_bpm} · SNR ${st.rppg.snr_db}dB`
    : `BUFFERING ${st.rppg.buffer_pct}%`;
  $('dualLockBadge').textContent = st.rppg.dual_lock ? '✓ DUAL-LOCK' : `QUAL ${st.rppg.quality_pct}%`;
  $('dualLockBadge').style.color = st.rppg.dual_lock ? '#34d399' : '#94a3b8';

  renderPulseWaveform($('waveCanvas'), st.rppg.waveform, st.rppg.dual_lock);
  renderCardiacSpectrum($('specCanvas'), st.rppg.spectrum_bins, st.rppg.spectrum_peak_bpm);

  // 5-channel stress delta subscores
  const subs = [
    ['CARDIAC', st.stress.subscores.cardiac, '#22d3ee'],
    ['OCULAR', st.stress.subscores.ocular, '#ff8c1a'],
    ['MICRO-EX', st.stress.subscores.micro, '#e879f9'],
    ['KINESIC', st.stress.subscores.kinesic, '#a855f7'],
    ['VOCAL', st.stress.subscores.vocal, '#10b981'],
  ];
  $('subscoreBars').innerHTML = subs.map(([name, val, col]) => `
    <div class="bar-row">
      <span>${name}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, val)}%;background:${col}"></div></div>
      <span style="text-align:right">${Math.round(val)}</span>
    </div>
  `).join('');

  const tBox = $('triggerList');
  tBox.innerHTML = '';
  if (!st.stress.triggers.length) {
    const s = document.createElement('span');
    s.className = 'muted mono';
    s.textContent = st.stress.calibrated ? 'All channels within calibrated baseline.' : 'Press [C] or "◎ 15s Baseline" to lock personal baseline.';
    tBox.appendChild(s);
  } else {
    for (const trig of st.stress.triggers) {
      const chip = document.createElement('span');
      chip.className = 'trig-chip';
      chip.textContent = trig;
      tBox.appendChild(chip);
    }
  }

  // 7-Emotion FACS bars + Duchenne vs Masked Smile banner
  $('affectPrimary').textContent = st.stress.affect_label;
  const sb = $('smileBanner');
  if (st.stress.smile_type === 'DUCHENNE (GENUINE)') {
    sb.className = 'smile-banner mono genuine';
    $('smileTypeVal').textContent = '✓ DUCHENNE (GENUINE AU6+AU12)';
  } else if (st.stress.smile_type === 'MASKED / SOCIAL') {
    sb.className = 'smile-banner mono masked';
    $('smileTypeVal').textContent = '⚠ MASKED / SOCIAL (NO AU6)';
  } else {
    sb.className = 'smile-banner mono';
    $('smileTypeVal').textContent = 'NO SMILE ACTIVE';
  }

  const affColors = {
    Joy: '#10b981', Anger: '#f43f5e', Surprise: '#22d3ee',
    Fear: '#a855f7', Disgust: '#84cc16', Sadness: '#60a5fa', Contempt: '#f59e0b',
  };
  $('affectBars').innerHTML = Object.entries(st.stress.affect_scores || {}).map(([name, pct]) => `
    <div class="bar-row">
      <span>${name}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, pct)}%;background:${affColors[name] || '#ff8c1a'}"></div></div>
      <span style="text-align:right">${Math.round(pct)}%</span>
    </div>
  `).join('');

  $('gazeMeta').textContent = `AVERSION ${st.stress.gaze_aversion_pct}%`;
  $('pitchBadge').textContent = st.micEnabled
    ? (st.audio.speaking ? `${st.audio.pitchHz} Hz · ${st.audio.db} dB` : `MIC LIVE · ${st.audio.db} dB`)
    : 'MIC OFF';
}

// === MODE SWITCHER & CONTROLS ===
async function switchMode(mode) {
  if (mode === 'oracle' || mode === 'vault') {
    if (audio.active) await toggleMic();
    oracle.show(mode);
    return;
  }
  document.querySelectorAll('#modePills .pill').forEach((p) => p.classList.toggle('active', p.dataset.mode === mode));
  store.set({ mode });
  const isEul = mode === 'eulerian';
  $('eulerianImg').hidden = !isEul;
  $('eulerianControls').hidden = !isEul;
  $('hudCanvas').hidden = isEul;
  if (isEul) $('eyeCamPip').hidden = true;

  if (mode === 'pose') await vision.ensurePose();
  if (mode === 'terminator') await vision.ensureObjects();
  if (isEul) ensureEulerianWs();
}

store.subscribe(renderTelemetryUi);
connectTelemetryWs();
fetchHealth();

$('modePills').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-mode]');
  if (btn) switchMode(btn.dataset.mode);
});

$('btnWebcam').addEventListener('click', async () => {
  try { await startWebcam(); } catch (err) { pushLog(`Webcam error: ${err.message}`, 'alert'); }
});

$('videoFileInput').addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  if (f) await loadVideoFile(f);
  e.target.value = '';
});

const stage = $('stageWrap');
stage.addEventListener('dragover', (e) => e.preventDefault());
stage.addEventListener('drop', async (e) => {
  e.preventDefault();
  const f = e.dataTransfer?.files?.[0];
  if (f && f.type.startsWith('video/')) await loadVideoFile(f);
});

async function toggleMic() {
  if (audio.active) {
    audio.stop();
    store.set({ micEnabled: false });
    $('btnMic').textContent = '🎙️ Mic: OFF';
  } else {
    try {
      await audio.start();
      store.set({ micEnabled: true });
      $('btnMic').textContent = '🎙️ Mic: LIVE';
    } catch (err) { pushLog(`Mic error: ${err.message}`, 'alert'); }
  }
}
$('btnMic').addEventListener('click', toggleMic);

$('btnSfx').addEventListener('click', () => {
  const next = !store.get().sfxEnabled;
  store.set({ sfxEnabled: next });
  $('btnSfx').textContent = next ? '🔊 SFX ON' : '🔇 SFX';
  if (next) playPing(980, 0.06);
});

function triggerCalibrate() {
  if (telemetryWs?.readyState === 1 && !$('btnCalibrate').disabled) {
    telemetryWs.send(JSON.stringify({ cmd: 'calibrate' }));
    pushLog('Started 15-second personal baseline calibration...', 'q');
  }
}
$('btnCalibrate').addEventListener('click', triggerCalibrate);

$('alphaSlider').addEventListener('input', (e) => { $('alphaVal').textContent = `${e.target.value}x`; });
$('splitSlider').addEventListener('input', (e) => { $('splitVal').textContent = `${e.target.value}%`; });
$('btnEulerianReset').addEventListener('click', () => {
  if (eulerianWs?.readyState === 1) eulerianWs.send(JSON.stringify({ cmd: 'reset' }));
});

$('btnNewSession').addEventListener('click', async () => {
  const label = $('subjectInput').value.trim() || 'Subject-01';
  const res = await fetch('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subject_label: label, notes: 'Scorpion Vision v2.0 Live Session' }),
  });
  const data = await res.json();
  store.set({ sessionId: data.id, subjectLabel: label });
  $('btnExportReport').disabled = false;
  pushLog(`SQLite Session #${data.id} started for "${label}"`, 'q');
});

async function submitQuestion() {
  const text = $('questionInput').value.trim();
  if (!text) return;
  const kind = $('questionKind').value;
  store.set({ lastQuestionTs: performance.now() });
  $('questionInput').value = '';
  qCounter++;
  polyMarkers.push({
    idx: Math.max(0, polyHistory.length - 1),
    kind,
    tag: kind === 'CONTROL' ? `C${qCounter}` : `Q${qCounter}`,
  });

  const sid = store.get().sessionId;
  if (sid) {
    await fetch(`/api/sessions/${sid}/question`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question_text: text, kind }),
    });
  }
  pushLog(`[${kind} #${qCounter}] "${text}"`, 'q');
  playPing(740, 0.05);
}
$('btnMarkQ').addEventListener('click', submitQuestion);
$('questionInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitQuestion(); });

$('btnExportReport').addEventListener('click', async () => {
  const sid = store.get().sessionId;
  if (!sid) return;
  const res = await fetch(`/api/sessions/${sid}/report`);
  const md = await res.text();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
  a.download = `voight-kampff-session-${sid}.md`;
  a.click();
});

// Operator keyboard hotkeys (ignored when typing inside text inputs)
window.addEventListener('keydown', (e) => {
  if (oracle.open) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (e.key === '1') switchMode('voight');
  else if (e.key === '2') switchMode('eulerian');
  else if (e.key === '3') switchMode('pose');
  else if (e.key === '4') switchMode('terminator');
  else if (e.key === '6') switchMode('vault');
  else if (e.key === '5') switchMode('oracle');
  else if (e.key.toLowerCase() === 'c') triggerCalibrate();
  else if (e.key.toLowerCase() === 'm') toggleMic();
  else if (e.key.toLowerCase() === 'q') { e.preventDefault(); $('questionInput').focus(); }
});

// MIT Eulerian Batch Lab
$('eulerianFile').addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  $('eulerianFileName').textContent = f ? f.name : 'No file chosen';
});

$('btnRunEulerian').addEventListener('click', async () => {
  const f = $('eulerianFile').files?.[0];
  if (!f) { $('eulerianJobStatus').textContent = 'Pick a short video clip first.'; return; }
  const fd = new FormData();
  fd.append('file', f);
  fd.append('mode', $('eulerianMode').value);
  fd.append('alpha', $('eulerianAlpha').value);
  fd.append('freq_low_hz', $('eulerianLo').value);
  fd.append('freq_high_hz', $('eulerianHi').value);

  $('btnRunEulerian').disabled = true;
  $('eulerianJobStatus').textContent = 'Running OpenCV Gaussian/Laplacian pyramids + SciPy Butterworth bandpass...';
  try {
    const res = await fetch('/api/eulerian/process', { method: 'POST', body: fd });
    if (!res.ok) throw new Error(await res.text());
    const data = await res.json();
    $('eulerianResult').hidden = false;
    $('eulerianOutVideo').src = data.video_url;
    $('eulerianMeta').textContent =
      `RENDERED ${data.frame_count} frames (${data.width}x${data.height} @ ${data.fps} FPS) in ${data.processing_sec}s · ` +
      `Mode: ${data.mode} · Gain: ${data.alpha}x · Band: ${data.freq_low_hz}-${data.freq_high_hz} Hz` +
      (data.estimated_peak_bpm ? ` · Peak Freq: ~${data.estimated_peak_bpm} BPM` : '');
    $('eulerianJobStatus').textContent = `Done in ${data.processing_sec}s!`;
  } catch (err) {
    $('eulerianJobStatus').textContent = `Error: ${err.message}`;
  } finally {
    $('btnRunEulerian').disabled = false;
  }
});

renderTelemetryUi(store.get());
