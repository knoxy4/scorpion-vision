/**
 * @file store.js
 * @description Single-source-of-truth reactive state store for Scorpion Vision v2.0.
 */

const initialState = {
  mode: 'voight',
  sourceActive: false,
  sourceType: 'idle',
  micEnabled: false,
  sfxEnabled: false,
  wsConnected: false,
  fps: 0,
  sessionId: null,
  subjectLabel: 'Subject-01',
  lastQuestionTs: null,
  rppg: {
    ready: false,
    dual_lock: false,
    buffer_pct: 0,
    bpm: null,
    pos_bpm: null,
    chrom_bpm: null,
    snr_db: 0,
    quality_pct: 0,
    hrv_rmssd_ms: null,
    breath_rpm: null,
    waveform: [],
    spectrum_bins: [],
    spectrum_peak_bpm: null,
  },
  stress: {
    calibrating: false,
    calibration_pct: 0,
    calibrated: false,
    stress_index: 0,
    band_label: 'BASELINE NOMINAL',
    subscores: { cardiac: 0, ocular: 0, micro: 0, kinesic: 0, vocal: 0 },
    blink_rate: 0,
    facial_tension: 0,
    micro_asymmetry: 0,
    gaze_velocity: 0,
    gaze_aversion_pct: 0,
    smile_type: 'NONE',
    affect_label: 'NEUTRAL',
    affect_scores: { Joy: 0, Anger: 0, Surprise: 0, Fear: 0, Disgust: 0, Sadness: 0, Contempt: 0 },
    micro_flash: null,
    head_pose: { yaw: 0, pitch: 0, roll: 0 },
    triggers: [],
  },
  gaze: { x: 0, y: 0 },
  blendshapes: {},
  audio: { db: -80, pitchHz: 0, jitter: 0, speaking: false },
};

class ReactiveStore {
  /** @param {typeof initialState} seed */
  constructor(seed) {
    this._state = structuredClone(seed);
    /** @type {Set<(state: typeof initialState) => void>} */
    this._listeners = new Set();
  }

  /** @returns {typeof initialState} */
  get() {
    return this._state;
  }

  /** @param {Partial<typeof initialState>} patch */
  set(patch) {
    Object.assign(this._state, patch);
    for (const fn of this._listeners) fn(this._state);
  }

  /** @param {(state: typeof initialState) => void} fn */
  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }
}

export const store = new ReactiveStore(initialState);
