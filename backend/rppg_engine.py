"""Dual-algorithm clinical contactless webcam rPPG + respiration engine.

Runs two peer-reviewed rPPG projections in parallel for cross-validated cardiac lock:
 1. POS   — Plane-Orthogonal-to-Skin (Wang et al., IEEE TBME 2017)
 2. CHROM — Chrominance-based rPPG   (De Haan & Jeanne, IEEE TBME 2013)

Outputs:
 - Cross-validated BPM + Dual-Lock agreement indicator (|POS - CHROM| <= 4.5 BPM)
 - Spectral Signal-to-Noise Ratio (dB) + Signal Quality Index (0..100%)
 - Heart Rate Variability (HRV RMSSD in ms)
 - Contactless Respiration / Breathing Rate (BR/min from 0.15-0.45 Hz modulation)
 - Live 48-bin cardiac FFT power spectrum (45-165 BPM) & 96-pt normalized PPG waveform
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field

import numpy as np
from scipy.signal import butter, find_peaks, sosfiltfilt


@dataclass
class RppgReading:
    """Latest cross-validated contactless cardiac & respiratory telemetry snapshot."""

    ready: bool
    dual_lock: bool
    buffer_pct: int
    bpm: float | None
    pos_bpm: float | None
    chrom_bpm: float | None
    snr_db: float
    quality_pct: int
    hrv_rmssd_ms: float | None
    breath_rpm: float | None
    waveform: list[float] = field(default_factory=list)
    spectrum_bins: list[float] = field(default_factory=list)
    spectrum_peak_bpm: float | None = None


class PosRppgEngine:
    """Real-time dual-algorithm (POS + CHROM) cardiac & respiratory extractor."""

    def __init__(
        self,
        window_sec: float = 12.0,
        target_fs: float = 30.0,
        min_sec: float = 4.0,
    ) -> None:
        """Initialize the sliding-window dual rPPG + respiration processor.

        Args:
            window_sec: Rolling analysis window in seconds (12s enables respiration detection).
            target_fs: Uniform resampling rate in Hz.
            min_sec: Minimum buffered seconds before emitting cardiac lock.
        """
        self.window_sec = window_sec
        self.target_fs = target_fs
        self.min_sec = min_sec
        self._samples: deque[tuple[float, float, float, float]] = deque(maxlen=720)
        self._sos_cardiac = butter(
            4,
            [0.70, 3.00],
            btype="bandpass",
            fs=self.target_fs,
            output="sos",
        )
        self._sos_resp = butter(
            3,
            [0.14, 0.48],
            btype="bandpass",
            fs=self.target_fs,
            output="sos",
        )
        self._ema_bpm: float | None = None
        self._ema_resp: float | None = None

    def reset(self) -> None:
        """Clear buffered RGB samples and EMA states."""
        self._samples.clear()
        self._ema_bpm = None
        self._ema_resp = None

    def push(self, timestamp_sec: float, r: float, g: float, b: float) -> RppgReading:
        """Ingest one facial skin RGB sample and compute dual-algorithm cardiac telemetry.

        Args:
            timestamp_sec: Monotonic timestamp in seconds.
            r: Mean red skin channel (0-255).
            g: Mean green skin channel (0-255).
            b: Mean blue skin channel (0-255).

        Returns:
            RppgReading with POS/CHROM BPM, Dual-Lock flag, HRV, breathing rate, and FFT spectrum.
        """
        if self._samples and timestamp_sec <= self._samples[-1][0]:
            timestamp_sec = self._samples[-1][0] + (1.0 / self.target_fs)

        self._samples.append((timestamp_sec, r, g, b))

        cutoff = timestamp_sec - self.window_sec
        while len(self._samples) > 10 and self._samples[0][0] < cutoff:
            self._samples.popleft()

        span = self._samples[-1][0] - self._samples[0][0]
        buf_pct = int(min(100.0, (span / self.min_sec) * 100.0))
        if span < self.min_sec or len(self._samples) < 48:
            return RppgReading(False, False, buf_pct, None, None, None, 0.0, 0, None, None)

        arr = np.asarray(self._samples, dtype=np.float64)
        t_raw = arr[:, 0]
        n_uniform = int(span * self.target_fs)
        if n_uniform < 64:
            return RppgReading(False, False, buf_pct, None, None, None, 0.0, 0, None, None)

        t_grid = np.linspace(t_raw[0], t_raw[-1], n_uniform)
        rgb = np.column_stack(
            [
                np.interp(t_grid, t_raw, arr[:, 1]),
                np.interp(t_grid, t_raw, arr[:, 2]),
                np.interp(t_grid, t_raw, arr[:, 3]),
            ]
        )

        # Motion / lighting stability metric (penalize violent jumps in luminance)
        luma = np.mean(rgb, axis=1)
        luma_jitter = float(np.std(np.diff(luma))) / (float(np.mean(luma)) + 1e-6)
        stability = float(np.clip(1.0 - luma_jitter * 28.0, 0.1, 1.0))

        pos_raw = self._compute_pos_signal(rgb)
        chrom_raw = self._compute_chrom_signal(rgb)
        if float(np.std(pos_raw)) < 1e-8:
            return RppgReading(False, False, buf_pct, None, None, None, 0.0, 0, None, None)

        pos_filt = sosfiltfilt(self._sos_cardiac, pos_raw)
        pos_std = float(np.std(pos_filt))
        if pos_std < 1e-9:
            return RppgReading(False, False, buf_pct, None, None, None, 0.0, 0, None, None)
        pos_norm = pos_filt / pos_std

        pos_bpm, pos_snr, spec_bins = self._estimate_bpm_fft(pos_norm)

        chrom_bpm = pos_bpm
        chrom_snr = 0.0
        if float(np.std(chrom_raw)) > 1e-8:
            chrom_filt = sosfiltfilt(self._sos_cardiac, chrom_raw)
            c_std = float(np.std(chrom_filt))
            if c_std > 1e-9:
                chrom_bpm, chrom_snr, _ = self._estimate_bpm_fft(chrom_filt / c_std)

        dual_lock = (abs(pos_bpm - chrom_bpm) <= 4.5) and (pos_snr >= 1.5)
        fused_bpm = (0.60 * pos_bpm + 0.40 * chrom_bpm) if dual_lock else pos_bpm
        best_snr = max(pos_snr, chrom_snr)

        # Signal quality index (0..100%) combining SNR, dual-lock agreement, and lighting stability
        snr_score = float(np.clip((best_snr + 2.0) / 11.0, 0.0, 1.0))
        qual_pct = int(
            np.clip(
                (0.55 * snr_score + 0.25 * (1.0 if dual_lock else 0.35) + 0.20 * stability) * 100.0,
                0.0,
                100.0,
            )
        )

        if best_snr >= 1.2:
            if self._ema_bpm is None:
                self._ema_bpm = fused_bpm
            else:
                alpha = (
                    0.26 if dual_lock else (0.18 if abs(fused_bpm - self._ema_bpm) < 16.0 else 0.09)
                )
                self._ema_bpm = (1.0 - alpha) * self._ema_bpm + alpha * fused_bpm

        hrv_ms = self._estimate_hrv_rmssd(pos_norm)
        breath_rpm = self._estimate_respiration(rgb, span)

        # Downsample last 4.5s to 96 points for crisp ECG/PPG trace
        tail = pos_norm[-int(self.target_fs * 4.5) :]
        idx = np.linspace(0, len(tail) - 1, 96).astype(int)
        wave_out = [round(float(np.clip(v, -3.0, 3.0)), 3) for v in tail[idx]]

        return RppgReading(
            ready=self._ema_bpm is not None,
            dual_lock=dual_lock,
            buffer_pct=100,
            bpm=round(self._ema_bpm, 1) if self._ema_bpm is not None else round(fused_bpm, 1),
            pos_bpm=round(pos_bpm, 1),
            chrom_bpm=round(chrom_bpm, 1),
            snr_db=round(best_snr, 2),
            quality_pct=qual_pct,
            hrv_rmssd_ms=round(hrv_ms, 1) if hrv_ms is not None else None,
            breath_rpm=round(breath_rpm, 1) if breath_rpm is not None else None,
            waveform=wave_out,
            spectrum_bins=spec_bins,
            spectrum_peak_bpm=round(pos_bpm, 1),
        )

    def _compute_pos_signal(self, rgb: np.ndarray) -> np.ndarray:
        """Overlap-add Plane-Orthogonal-to-Skin (POS) projection."""
        n = rgb.shape[0]
        win_len = max(16, int(round(1.6 * self.target_fs)))
        h = np.zeros(n, dtype=np.float64)

        for start in range(0, n - win_len + 1):
            seg = rgb[start : start + win_len]
            means = np.mean(seg, axis=0)
            if np.any(means < 1.0):
                continue
            cn = seg / means
            s1 = cn[:, 1] - cn[:, 2]
            s2 = cn[:, 1] + cn[:, 2] - 2.0 * cn[:, 0]
            std_s2 = float(np.std(s2))
            alpha = float(np.std(s1)) / std_s2 if std_s2 > 1e-8 else 0.0
            p = s1 + alpha * s2
            h[start : start + win_len] += p - float(np.mean(p))

        return h

    def _compute_chrom_signal(self, rgb: np.ndarray) -> np.ndarray:
        """Overlap-add Chrominance-based (CHROM) rPPG projection (De Haan & Jeanne 2013)."""
        n = rgb.shape[0]
        win_len = max(16, int(round(1.6 * self.target_fs)))
        h = np.zeros(n, dtype=np.float64)

        for start in range(0, n - win_len + 1):
            seg = rgb[start : start + win_len]
            means = np.mean(seg, axis=0)
            if np.any(means < 1.0):
                continue
            cn = seg / means
            x_s = 3.0 * cn[:, 0] - 2.0 * cn[:, 1]
            y_s = 1.5 * cn[:, 0] + cn[:, 1] - 1.5 * cn[:, 2]
            std_y = float(np.std(y_s))
            alpha = float(np.std(x_s)) / std_y if std_y > 1e-8 else 0.0
            p = x_s - alpha * y_s
            h[start : start + win_len] += p - float(np.mean(p))

        return h

    def _estimate_bpm_fft(self, signal: np.ndarray) -> tuple[float, float, list[float]]:
        """Estimate heart rate (BPM), spectral SNR (dB), and 48-bin live spectrum (45-165 BPM)."""
        n = len(signal)
        windowed = signal * np.hanning(n)
        n_fft = max(2048, 1 << int(np.ceil(np.log2(n * 4))))
        spec = np.abs(np.fft.rfft(windowed, n=n_fft)) ** 2
        freqs = np.fft.rfftfreq(n_fft, d=1.0 / self.target_fs)

        band_mask = (freqs >= 0.75) & (freqs <= 2.75)  # 45..165 BPM
        band_freqs = freqs[band_mask]
        band_spec = spec[band_mask]
        if len(band_spec) < 5:
            return 72.0, 0.0, [0.0] * 48

        peak_idx = int(np.argmax(band_spec))
        peak_freq = float(band_freqs[peak_idx])

        if 0 < peak_idx < len(band_spec) - 1:
            y0, y1, y2 = (
                float(band_spec[peak_idx - 1]),
                float(band_spec[peak_idx]),
                float(band_spec[peak_idx + 1]),
            )
            denom = y0 - 2.0 * y1 + y2
            if abs(denom) > 1e-12:
                delta = 0.5 * (y0 - y2) / denom
                df = float(band_freqs[1] - band_freqs[0])
                peak_freq += float(np.clip(delta, -0.5, 0.5)) * df

        sig_mask = np.abs(band_freqs - peak_freq) <= 0.12
        sig_power = float(np.sum(band_spec[sig_mask]))
        noise_power = float(np.sum(band_spec[~sig_mask])) + 1e-12
        snr_db = float(10.0 * np.log10(max(sig_power / noise_power, 1e-6)))

        # Normalized 48-bin spectrum for the live HUD Cardiac Spectrum Analyzer
        max_p = float(np.max(band_spec)) + 1e-12
        edges = np.linspace(0, len(band_spec), 49).astype(int)
        bins: list[float] = []
        for i in range(48):
            chunk = band_spec[edges[i] : max(edges[i] + 1, edges[i + 1])]
            bins.append(round(float(np.max(chunk) / max_p), 3))

        return peak_freq * 60.0, snr_db, bins

    def _estimate_hrv_rmssd(self, signal: np.ndarray) -> float | None:
        """Compute short-term Heart Rate Variability (RMSSD in ms)."""
        min_dist = int(0.35 * self.target_fs)
        peaks, _ = find_peaks(signal, distance=min_dist, prominence=0.35)
        if len(peaks) < 4:
            return None
        ibis_ms = np.diff(peaks) * (1000.0 / self.target_fs)
        valid = ibis_ms[(ibis_ms >= 350.0) & (ibis_ms <= 1400.0)]
        if len(valid) < 3:
            return None
        diffs = np.diff(valid)
        rmssd = float(np.sqrt(np.mean(diffs**2)))
        return float(np.clip(rmssd, 5.0, 220.0))

    def _estimate_respiration(self, rgb: np.ndarray, span_sec: float) -> float | None:
        """Extract contactless breathing rate (breaths/min) from 0.14-0.48 Hz modulation."""
        if span_sec < 8.0 or rgb.shape[0] < 180:
            return None
        g_norm = rgb[:, 1] / (float(np.mean(rgb[:, 1])) + 1e-6)
        resp = sosfiltfilt(self._sos_resp, g_norm)
        n = len(resp)
        n_fft = max(2048, 1 << int(np.ceil(np.log2(n * 4))))
        spec = np.abs(np.fft.rfft(resp * np.hanning(n), n=n_fft)) ** 2
        freqs = np.fft.rfftfreq(n_fft, d=1.0 / self.target_fs)
        mask = (freqs >= 0.15) & (freqs <= 0.45)  # 9..27 breaths/min
        if not np.any(mask):
            return None
        pk_hz = float(freqs[mask][int(np.argmax(spec[mask]))])
        rpm = pk_hz * 60.0
        if self._ema_resp is None:
            self._ema_resp = rpm
        else:
            self._ema_resp = 0.85 * self._ema_resp + 0.15 * rpm
        return self._ema_resp
