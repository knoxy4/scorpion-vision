"""Voight-Kampff v2.0 baseline calibration, FACS affect, Duchenne smile & micro-flash analyzer.

Computes calibrated physiological & behavioral deltas against each subject's own 15-second
resting baseline across 5 observable channels plus:
 - Real Paul Ekman FACS Duchenne (Genuine) vs Masked/Social Smile classification
 - Sub-500ms Micro-Expression Flash Catcher (Lip Suppress, Brow Flash, Contempt Asym, Startle)
 - 3D Head-Pose Kinematics (Yaw/Pitch/Roll stability & sudden head-freeze detection)
 - Gaze Aversion % (time looking off-axis from camera)
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field

import numpy as np

from backend.models import TelemetryPacket
from backend.rppg_engine import RppgReading


@dataclass
class SubjectBaseline:
    """Resting physiological baseline captured during the 15s calibration phase."""

    bpm_mean: float = 72.0
    hrv_mean: float = 42.0
    blink_rate_bpm: float = 15.0
    facial_tension_mean: float = 0.08
    asymmetry_mean: float = 0.04
    gaze_vel_mean: float = 0.05
    fidget_mean: float = 0.06
    pitch_hz_mean: float = 0.0
    head_motion_mean: float = 1.2
    calibrated: bool = False


@dataclass
class StressSnapshot:
    """Live multi-modal Voight-Kampff v2.0 telemetry & anomaly summary."""

    calibrating: bool
    calibration_pct: int
    calibrated: bool
    stress_index: float
    band_label: str
    subscores: dict[str, float]
    blink_rate_per_min: float
    facial_tension: float
    micro_asymmetry: float
    gaze_velocity: float
    gaze_aversion_pct: float
    smile_type: str  # "NONE" | "DUCHENNE (GENUINE)" | "MASKED / SOCIAL"
    affect_label: str
    affect_scores: dict[str, float] = field(default_factory=dict)
    micro_flash: str | None = None
    head_pose: dict[str, float] = field(default_factory=dict)
    triggers: list[str] = field(default_factory=list)
    anomaly_triggered: bool = False


class VoightKampffAnalyzer:
    """Tracks subject baseline and computes live multi-modal physiological deltas."""

    CALIBRATION_SEC = 15.0

    def __init__(self) -> None:
        """Initialize calibration buffers, gaze history, and micro-expression flash detectors."""
        self.baseline = SubjectBaseline()
        self._calibrating = False
        self._calib_start_sec: float | None = None
        self._calib_bpm: list[float] = []
        self._calib_hrv: list[float] = []
        self._calib_tension: list[float] = []
        self._calib_asym: list[float] = []
        self._calib_gaze: list[float] = []
        self._calib_fidget: list[float] = []
        self._calib_pitch: list[float] = []
        self._calib_head: list[float] = []
        self._calib_blinks = 0

        self._blink_timestamps: deque[float] = deque(maxlen=120)
        self._prev_blink = False
        self._prev_gaze: tuple[float, float] | None = None
        self._gaze_vel_hist: deque[float] = deque(maxlen=45)
        self._gaze_off_hist: deque[int] = deque(maxlen=150)

        self._prev_pose: tuple[float, float, float] | None = None
        self._head_vel_hist: deque[float] = deque(maxlen=45)

        # Short rolling buffer for sub-500ms micro-expression flash detection
        self._flash_cooldown_sec = 0.0
        self._prev_au: dict[str, float] = {}
        self._ema_stress = 0.0
        self._last_anomaly_sec = 0.0

    def start_calibration(self) -> None:
        """Start a fresh 15-second resting baseline capture."""
        self._calibrating = True
        self._calib_start_sec = None
        self._calib_bpm.clear()
        self._calib_hrv.clear()
        self._calib_tension.clear()
        self._calib_asym.clear()
        self._calib_gaze.clear()
        self._calib_fidget.clear()
        self._calib_pitch.clear()
        self._calib_head.clear()
        self._calib_blinks = 0
        self.baseline.calibrated = False

    def reset(self) -> None:
        """Reset all history and baseline data."""
        self.baseline = SubjectBaseline()
        self._calibrating = False
        self._calib_start_sec = None
        self._blink_timestamps.clear()
        self._gaze_vel_hist.clear()
        self._gaze_off_hist.clear()
        self._head_vel_hist.clear()
        self._prev_blink = False
        self._prev_gaze = None
        self._prev_pose = None
        self._prev_au.clear()
        self._ema_stress = 0.0

    def update(self, pkt: TelemetryPacket, rppg: RppgReading) -> StressSnapshot:
        """Process one incoming telemetry packet and return live v2.0 stress & FACS analysis."""
        t_sec = pkt.timestamp_ms / 1000.0
        bs = pkt.blendshapes

        # 1. Blink edge detection & 30s rolling blinks/min
        if pkt.blink_active and not self._prev_blink:
            self._blink_timestamps.append(t_sec)
            if self._calibrating:
                self._calib_blinks += 1
        self._prev_blink = pkt.blink_active

        while self._blink_timestamps and (t_sec - self._blink_timestamps[0]) > 30.0:
            self._blink_timestamps.popleft()
        blink_rate = float(len(self._blink_timestamps) * 2.0)

        # 2. Gaze velocity & Gaze Aversion % (looking > 0.34 off-axis)
        if self._prev_gaze is None:
            gaze_v = 0.0
        else:
            gaze_v = float(
                np.hypot(pkt.gaze_x - self._prev_gaze[0], pkt.gaze_y - self._prev_gaze[1])
            )
        self._prev_gaze = (pkt.gaze_x, pkt.gaze_y)
        self._gaze_vel_hist.append(gaze_v)
        gaze_vel_avg = float(np.mean(self._gaze_vel_hist))

        off_axis = 1 if (abs(pkt.gaze_x) > 0.34 or abs(pkt.gaze_y) > 0.34) else 0
        self._gaze_off_hist.append(off_axis)
        gaze_aversion_pct = round(float(np.mean(self._gaze_off_hist) * 100.0), 1)

        # 3. 3D Head-Pose Velocity (Yaw, Pitch, Roll degrees)
        cur_pose = (pkt.head_yaw, pkt.head_pitch, pkt.head_roll)
        if self._prev_pose is None:
            head_vel = 0.0
        else:
            head_vel = float(
                abs(cur_pose[0] - self._prev_pose[0])
                + abs(cur_pose[1] - self._prev_pose[1])
                + abs(cur_pose[2] - self._prev_pose[2])
            )
        self._prev_pose = cur_pose
        self._head_vel_hist.append(head_vel)
        head_vel_avg = float(np.mean(self._head_vel_hist))

        # 4. FACS Action Unit Groups & Real Ekman Duchenne vs Masked Smile Classifier
        brow_furrow = 0.5 * (bs.get("browDownLeft", 0.0) + bs.get("browDownRight", 0.0))
        brow_up = 0.5 * (bs.get("browOuterUpLeft", 0.0) + bs.get("browOuterUpRight", 0.0))
        brow_inner = bs.get("browInnerUp", 0.0)
        lip_press = 0.5 * (bs.get("mouthPressLeft", 0.0) + bs.get("mouthPressRight", 0.0))
        lip_tight = 0.5 * (bs.get("mouthRollLower", 0.0) + bs.get("mouthRollUpper", 0.0))
        eye_squint = 0.5 * (bs.get("eyeSquintLeft", 0.0) + bs.get("eyeSquintRight", 0.0))
        cheek_squint = 0.5 * (bs.get("cheekSquintLeft", 0.0) + bs.get("cheekSquintRight", 0.0))
        eye_wide = 0.5 * (bs.get("eyeWideLeft", 0.0) + bs.get("eyeWideRight", 0.0))
        nose_sneer = 0.5 * (bs.get("noseSneerLeft", 0.0) + bs.get("noseSneerRight", 0.0))
        smile_avg = 0.5 * (bs.get("mouthSmileLeft", 0.0) + bs.get("mouthSmileRight", 0.0))
        jaw_open = bs.get("jawOpen", 0.0)

        facial_tension = float(
            np.clip(
                0.30 * brow_furrow
                + 0.30 * lip_press
                + 0.15 * lip_tight
                + 0.15 * eye_squint
                + 0.10 * nose_sneer,
                0.0,
                1.0,
            )
        )

        smile_asym = abs(bs.get("mouthSmileLeft", 0.0) - bs.get("mouthSmileRight", 0.0))
        dimple_asym = abs(bs.get("mouthDimpleLeft", 0.0) - bs.get("mouthDimpleRight", 0.0))
        brow_asym = abs(bs.get("browOuterUpLeft", 0.0) - bs.get("browOuterUpRight", 0.0))
        micro_asym = float(
            np.clip(0.45 * smile_asym + 0.30 * dimple_asym + 0.25 * brow_asym, 0.0, 1.0)
        )

        # Real FACS Duchenne Smile (AU12 mouthSmile + AU6 cheekSquint/eyeSquint) vs Masked Smile
        if smile_avg >= 0.32:
            orbicularis = max(cheek_squint, eye_squint * 0.85)
            smile_type = "DUCHENNE (GENUINE)" if orbicularis >= 0.22 else "MASKED / SOCIAL"
        else:
            smile_type = "NONE"

        # All 7 Classic Paul Ekman FACS Universal Expression Vectors (0..100%)
        frown_avg = 0.5 * (bs.get("mouthFrownLeft", 0.0) + bs.get("mouthFrownRight", 0.0))
        mouth_stretch = 0.5 * (bs.get("mouthStretchLeft", 0.0) + bs.get("mouthStretchRight", 0.0))
        affect_scores = {
            "Joy": round(
                float(np.clip((0.72 * smile_avg + 0.28 * cheek_squint) * 125.0, 0.0, 100.0)), 1
            ),
            "Anger": round(
                float(
                    np.clip(
                        (0.45 * brow_furrow + 0.35 * lip_press + 0.20 * eye_squint) * 145.0,
                        0.0,
                        100.0,
                    )
                ),
                1,
            ),
            "Surprise": round(
                float(
                    np.clip(
                        (0.45 * eye_wide + 0.35 * brow_up + 0.20 * jaw_open) * 145.0, 0.0, 100.0
                    )
                ),
                1,
            ),
            "Fear": round(
                float(
                    np.clip(
                        (0.40 * eye_wide + 0.35 * brow_inner + 0.25 * mouth_stretch) * 150.0,
                        0.0,
                        100.0,
                    )
                ),
                1,
            ),
            "Disgust": round(
                float(
                    np.clip(
                        (0.65 * nose_sneer + 0.35 * bs.get("mouthUpperUpLeft", 0.0)) * 165.0,
                        0.0,
                        100.0,
                    )
                ),
                1,
            ),
            "Sadness": round(
                float(np.clip((0.50 * brow_inner + 0.50 * frown_avg) * 155.0, 0.0, 100.0)), 1
            ),
            "Contempt": round(
                float(np.clip((0.75 * micro_asym + 0.25 * nose_sneer) * 165.0, 0.0, 100.0)), 1
            ),
        }
        top_affect = max(affect_scores, key=lambda k: affect_scores[k])
        affect_label = top_affect.upper() if affect_scores[top_affect] >= 24.0 else "NEUTRAL"

        # Sub-500ms Micro-Expression Flash Catcher (rapid onset delta)
        micro_flash: str | None = None
        cur_au = {
            "lip": lip_press,
            "brow": brow_furrow,
            "asym": micro_asym,
            "wide": eye_wide,
            "sneer": nose_sneer,
        }
        if self._prev_au and (t_sec - self._flash_cooldown_sec) >= 2.2:
            if cur_au["lip"] - self._prev_au.get("lip", 0.0) > 0.22 and cur_au["lip"] > 0.38:
                micro_flash = "MICRO-FLASH: LIP SUPPRESSION"
            elif cur_au["asym"] - self._prev_au.get("asym", 0.0) > 0.20 and cur_au["asym"] > 0.30:
                micro_flash = "MICRO-FLASH: UNILATERAL SMIRK/CONTEMPT"
            elif cur_au["wide"] - self._prev_au.get("wide", 0.0) > 0.24 and cur_au["wide"] > 0.35:
                micro_flash = "MICRO-FLASH: STARTLE / EYE WIDEN"
            elif (
                cur_au["sneer"] - self._prev_au.get("sneer", 0.0) > 0.22 and cur_au["sneer"] > 0.32
            ):
                micro_flash = "MICRO-FLASH: DISGUST / NOSE SNEER"
            elif cur_au["brow"] - self._prev_au.get("brow", 0.0) > 0.24 and cur_au["brow"] > 0.40:
                micro_flash = "MICRO-FLASH: BROW FURROW"
            if micro_flash is not None:
                self._flash_cooldown_sec = t_sec
        self._prev_au = cur_au

        # 5. Active 15-second baseline calibration
        calib_pct = 100 if self.baseline.calibrated else 0
        if self._calibrating:
            if self._calib_start_sec is None:
                self._calib_start_sec = t_sec
            elapsed = t_sec - self._calib_start_sec
            calib_pct = int(min(100.0, (elapsed / self.CALIBRATION_SEC) * 100.0))

            if rppg.ready and rppg.bpm is not None and rppg.snr_db >= 1.2:
                self._calib_bpm.append(rppg.bpm)
            if rppg.hrv_rmssd_ms is not None:
                self._calib_hrv.append(rppg.hrv_rmssd_ms)
            if pkt.face_detected:
                self._calib_tension.append(facial_tension)
                self._calib_asym.append(micro_asym)
                self._calib_gaze.append(gaze_vel_avg)
                self._calib_fidget.append(pkt.body_fidget)
                self._calib_head.append(head_vel_avg)
            if pkt.audio_pitch_hz > 65.0:
                self._calib_pitch.append(pkt.audio_pitch_hz)

            if elapsed >= self.CALIBRATION_SEC:
                self._finalize_calibration(elapsed)

        # 6. Five transparent channel stress deltas (0..100)
        triggers: list[str] = []

        cardiac_score = 0.0
        if rppg.ready and rppg.bpm is not None:
            bpm_delta = rppg.bpm - self.baseline.bpm_mean
            if bpm_delta > 3.0:
                cardiac_score += min(70.0, (bpm_delta / 22.0) * 70.0)
            if bpm_delta >= 9.0:
                triggers.append(f"BPM +{bpm_delta:.0f} vs base")
            if rppg.hrv_rmssd_ms is not None and self.baseline.hrv_mean > 10.0:
                hrv_drop = (self.baseline.hrv_mean - rppg.hrv_rmssd_ms) / self.baseline.hrv_mean
                if hrv_drop > 0.15:
                    cardiac_score += min(30.0, hrv_drop * 60.0)
                    if hrv_drop >= 0.35:
                        triggers.append("HRV drop (sympathetic)")

        ocular_score = 0.0
        blink_delta = abs(blink_rate - self.baseline.blink_rate_bpm)
        if blink_delta > 6.0:
            ocular_score += min(50.0, ((blink_delta - 6.0) / 22.0) * 50.0)
            if blink_rate > self.baseline.blink_rate_bpm + 12.0:
                triggers.append(f"Blink surge ({blink_rate:.0f}/m)")
            elif blink_rate < max(4.0, self.baseline.blink_rate_bpm - 10.0):
                triggers.append("Blink freeze")
        gaze_delta = gaze_vel_avg - self.baseline.gaze_vel_mean
        if gaze_delta > 0.04:
            ocular_score += min(35.0, (gaze_delta / 0.18) * 35.0)
        if gaze_aversion_pct >= 45.0:
            ocular_score = min(100.0, ocular_score + 20.0)
            triggers.append(f"Gaze aversion ({gaze_aversion_pct:.0f}%)")

        micro_score = 0.0
        tens_delta = facial_tension - self.baseline.facial_tension_mean
        asym_delta = micro_asym - self.baseline.asymmetry_mean
        if tens_delta > 0.05:
            micro_score += min(60.0, (tens_delta / 0.35) * 60.0)
            if lip_press > 0.35:
                triggers.append(f"Lip press ({int(lip_press * 100)}%)")
            elif brow_furrow > 0.35:
                triggers.append(f"Brow furrow ({int(brow_furrow * 100)}%)")
        if asym_delta > 0.06:
            micro_score += min(30.0, (asym_delta / 0.28) * 30.0)
        if smile_type == "MASKED / SOCIAL":
            micro_score = min(100.0, micro_score + 18.0)
            triggers.append("Non-Duchenne masked smile")

        kinesic_score = 0.0
        fid_delta = pkt.body_fidget - self.baseline.fidget_mean
        if fid_delta > 0.08:
            kinesic_score += min(55.0, (fid_delta / 0.45) * 55.0)
        if pkt.hand_to_face:
            kinesic_score = min(100.0, kinesic_score + 40.0)
            triggers.append("Hand-to-face adaptor")
        if (
            self.baseline.calibrated
            and head_vel_avg < (self.baseline.head_motion_mean * 0.25)
            and head_vel_avg < 0.25
        ):
            kinesic_score = min(100.0, kinesic_score + 20.0)

        vocal_score = 0.0
        if pkt.audio_pitch_hz > 65.0 and self.baseline.pitch_hz_mean > 65.0:
            pitch_ratio = abs(pkt.audio_pitch_hz - self.baseline.pitch_hz_mean) / (
                self.baseline.pitch_hz_mean
            )
            if pitch_ratio > 0.12:
                vocal_score += min(45.0, (pitch_ratio / 0.40) * 45.0)
        if pkt.audio_jitter > 0.25:
            vocal_score += min(35.0, pkt.audio_jitter * 45.0)
        if pkt.answer_latency_ms is not None and pkt.answer_latency_ms > 1200.0:
            vocal_score = min(100.0, vocal_score + 35.0)
            triggers.append(f"Latency {pkt.answer_latency_ms / 1000.0:.1f}s")

        raw_stress = (
            0.30 * cardiac_score
            + 0.22 * ocular_score
            + 0.26 * micro_score
            + 0.12 * kinesic_score
            + 0.10 * vocal_score
        )
        self._ema_stress = 0.72 * self._ema_stress + 0.28 * raw_stress
        stress_idx = round(float(np.clip(self._ema_stress, 0.0, 100.0)), 1)

        if stress_idx >= 65.0:
            band = "HIGH STRESS DELTA"
        elif stress_idx >= 38.0:
            band = "ELEVATED LOAD"
        else:
            band = "BASELINE NOMINAL"

        anomaly_triggered = False
        if (
            self.baseline.calibrated
            and stress_idx >= 58.0
            and (t_sec - self._last_anomaly_sec) >= 4.0
        ):
            self._last_anomaly_sec = t_sec
            anomaly_triggered = True

        return StressSnapshot(
            calibrating=self._calibrating,
            calibration_pct=calib_pct,
            calibrated=self.baseline.calibrated,
            stress_index=stress_idx,
            band_label=band,
            subscores={
                "cardiac": round(cardiac_score, 1),
                "ocular": round(ocular_score, 1),
                "micro": round(micro_score, 1),
                "kinesic": round(kinesic_score, 1),
                "vocal": round(vocal_score, 1),
            },
            blink_rate_per_min=round(blink_rate, 1),
            facial_tension=round(facial_tension, 3),
            micro_asymmetry=round(micro_asym, 3),
            gaze_velocity=round(gaze_vel_avg, 3),
            gaze_aversion_pct=gaze_aversion_pct,
            smile_type=smile_type,
            affect_label=affect_label,
            affect_scores=affect_scores,
            micro_flash=micro_flash,
            head_pose={
                "yaw": round(pkt.head_yaw, 1),
                "pitch": round(pkt.head_pitch, 1),
                "roll": round(pkt.head_roll, 1),
            },
            triggers=triggers[:4],
            anomaly_triggered=anomaly_triggered,
        )

    def _finalize_calibration(self, elapsed_sec: float) -> None:
        """Lock in captured subject resting baseline metrics."""
        self._calibrating = False
        if self._calib_bpm:
            self.baseline.bpm_mean = float(np.median(self._calib_bpm))
        if self._calib_hrv:
            self.baseline.hrv_mean = float(np.median(self._calib_hrv))
        if self._calib_tension:
            self.baseline.facial_tension_mean = float(np.mean(self._calib_tension))
        if self._calib_asym:
            self.baseline.asymmetry_mean = float(np.mean(self._calib_asym))
        if self._calib_gaze:
            self.baseline.gaze_vel_mean = float(np.mean(self._calib_gaze))
        if self._calib_fidget:
            self.baseline.fidget_mean = float(np.mean(self._calib_fidget))
        if self._calib_pitch:
            self.baseline.pitch_hz_mean = float(np.median(self._calib_pitch))
        if self._calib_head:
            self.baseline.head_motion_mean = max(0.3, float(np.mean(self._calib_head)))
        self.baseline.blink_rate_bpm = max(4.0, (self._calib_blinks / max(elapsed_sec, 1.0)) * 60.0)
        self.baseline.calibrated = True
