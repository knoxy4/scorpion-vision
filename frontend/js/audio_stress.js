/**
 * @file audio_stress.js
 * @description Real-time Web Audio microphone analyzer measuring vocal pitch (Hz),
 * pitch micro-jitter, dB energy, and question-to-answer response latency.
 */

export class AudioStressAnalyzer {
  constructor() {
    /** @type {AudioContext | null} */
    this.ctx = null;
    /** @type {AnalyserNode | null} */
    this.analyser = null;
    /** @type {MediaStream | null} */
    this.stream = null;
    this.active = false;
    this._buf = new Float32Array(2048);
    /** @type {number[]} */
    this._pitchHist = [];
    this._wasSpeaking = false;
  }

  /**
   * Request local microphone access and begin real-time FFT/autocorrelation tracking.
   * @returns {Promise<void>}
   */
  async start() {
    if (this.active) return;
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    src.connect(this.analyser);
    this.active = true;
    this._pitchHist = [];
    this._wasSpeaking = false;
  }

  /** Stop microphone capture and release audio resources. */
  stop() {
    this.active = false;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.ctx) {
      this.ctx.close();
      this.ctx = null;
    }
    this.analyser = null;
  }

  /**
   * Sample current voice energy (dB), fundamental pitch (Hz), jitter (0..1), and onset.
   * @returns {{ db: number, pitchHz: number, jitter: number, speaking: boolean, speechStarted: boolean }}
   */
  sample() {
    if (!this.active || !this.analyser || !this.ctx) {
      return { db: -80, pitchHz: 0, jitter: 0, speaking: false, speechStarted: false };
    }
    this.analyser.getFloatTimeDomainData(this._buf);

    let sumSq = 0;
    for (let i = 0; i < this._buf.length; i++) sumSq += this._buf[i] * this._buf[i];
    const rms = Math.sqrt(sumSq / this._buf.length);
    const db = rms > 1e-6 ? 20 * Math.log10(rms) : -80;
    const speaking = db > -36;
    const speechStarted = speaking && !this._wasSpeaking;
    this._wasSpeaking = speaking;

    let pitchHz = 0;
    if (speaking) {
      pitchHz = this._estimatePitch(this._buf, this.ctx.sampleRate);
      if (pitchHz >= 70 && pitchHz <= 420) {
        this._pitchHist.push(pitchHz);
        if (this._pitchHist.length > 24) this._pitchHist.shift();
      }
    }

    let jitter = 0;
    if (this._pitchHist.length >= 6) {
      let diffSum = 0;
      for (let i = 1; i < this._pitchHist.length; i++) {
        diffSum += Math.abs(this._pitchHist[i] - this._pitchHist[i - 1]);
      }
      const meanPitch = this._pitchHist.reduce((a, b) => a + b, 0) / this._pitchHist.length;
      jitter = Math.min(1, (diffSum / (this._pitchHist.length - 1)) / Math.max(meanPitch * 0.14, 1));
    }

    return {
      db: Number(db.toFixed(1)),
      pitchHz: Number(pitchHz.toFixed(1)),
      jitter: Number(jitter.toFixed(3)),
      speaking,
      speechStarted,
    };
  }

  /**
   * Simple normalized autocorrelation fundamental frequency estimator (70-420 Hz).
   * @param {Float32Array} buf
   * @param {number} sr
   * @returns {number}
   */
  _estimatePitch(buf, sr) {
    const minLag = Math.floor(sr / 420);
    const maxLag = Math.min(Math.floor(sr / 70), Math.floor(buf.length / 2));
    let bestLag = -1;
    let bestCorr = 0.25;
    for (let lag = minLag; lag <= maxLag; lag += 2) {
      let num = 0;
      let denA = 0;
      let denB = 0;
      for (let i = 0; i < maxLag; i += 2) {
        const a = buf[i];
        const b = buf[i + lag];
        num += a * b;
        denA += a * a;
        denB += b * b;
      }
      const corr = num / (Math.sqrt(denA * denB) + 1e-8);
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }
    return bestLag > 0 ? sr / bestLag : 0;
  }
}
