"""Pydantic v2 request, telemetry, and response models for Scorpion Vision."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class RgbSample(BaseModel):
    """Mean RGB values extracted from a facial skin ROI."""

    r: float = Field(..., ge=0.0, le=255.0)
    g: float = Field(..., ge=0.0, le=255.0)
    b: float = Field(..., ge=0.0, le=255.0)


class TelemetryPacket(BaseModel):
    """Single real-time multi-modal telemetry packet streamed from the browser GPU engine."""

    timestamp_ms: float = Field(..., gt=0.0)
    face_detected: bool = False
    skin_rgb: RgbSample | None = None
    blendshapes: dict[str, float] = Field(default_factory=dict)
    gaze_x: float = Field(0.0, ge=-1.0, le=1.0)
    gaze_y: float = Field(0.0, ge=-1.0, le=1.0)
    head_yaw: float = 0.0
    head_pitch: float = 0.0
    head_roll: float = 0.0
    blink_active: bool = False
    body_fidget: float = Field(0.0, ge=0.0, le=1.0)
    hand_to_face: bool = False
    audio_db: float = -80.0
    audio_pitch_hz: float = 0.0
    audio_jitter: float = Field(0.0, ge=0.0, le=1.0)
    answer_latency_ms: float | None = None
    session_id: int | None = None


class SessionCreateRequest(BaseModel):
    """Create a new Voight-Kampff interrogation / analysis session."""

    subject_label: str = Field(..., min_length=1, max_length=64)
    notes: str = Field("", max_length=500)


class QuestionMarkRequest(BaseModel):
    """Log an exact question timestamp marker during a live session."""

    question_text: str = Field(..., min_length=1, max_length=240)
    kind: Literal["CONTROL", "TEST", "NOTE"] = "TEST"


class EulerianProcessResult(BaseModel):
    """Metadata returned after rendering an MIT Eulerian magnified video clip."""

    job_id: str
    mode: Literal["pulse_color", "motion_amp"]
    video_url: str
    fps: float
    frame_count: int
    width: int
    height: int
    alpha: float
    freq_low_hz: float
    freq_high_hz: float
    estimated_peak_bpm: float | None
    processing_sec: float
