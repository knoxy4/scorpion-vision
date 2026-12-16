"""SQLite persistence for Voight-Kampff sessions, question markers, and stress anomalies."""

from __future__ import annotations

import json
import sqlite3
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from typing import Any


class VisionStorage:
    """File-based SQLite repository for Scorpion Vision interrogation & CV audit logs."""

    def __init__(self, db_path: Path) -> None:
        """Initialize SQLite connection settings and ensure schema exists.

        Args:
            db_path: Absolute path to the SQLite database file.
        """
        self.db_path = db_path
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with closing(self._connect()) as conn, conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    created_at TEXT NOT NULL,
                    subject_label TEXT NOT NULL,
                    notes TEXT NOT NULL DEFAULT '',
                    baseline_json TEXT NOT NULL DEFAULT '{}'
                );

                CREATE TABLE IF NOT EXISTS question_markers (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    question_text TEXT NOT NULL,
                    bpm REAL,
                    stress_index REAL,
                    FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS anomaly_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    stress_index REAL NOT NULL,
                    bpm REAL,
                    triggers_json TEXT NOT NULL,
                    subscores_json TEXT NOT NULL,
                    FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE
                );
                """
            )

    def create_session(self, subject_label: str, notes: str = "") -> dict[str, Any]:
        """Insert a new session record and return its representation."""
        now = datetime.now(UTC).isoformat()
        with closing(self._connect()) as conn, conn:
            cur = conn.execute(
                "INSERT INTO sessions (created_at, subject_label, notes) VALUES (?, ?, ?)",
                (now, subject_label.strip(), notes.strip()),
            )
            sid = int(cur.lastrowid)
        return {
            "id": sid,
            "created_at": now,
            "subject_label": subject_label.strip(),
            "notes": notes.strip(),
        }

    def update_baseline(self, session_id: int, baseline: dict[str, Any]) -> None:
        """Persist calibrated baseline statistics for an active session."""
        with closing(self._connect()) as conn, conn:
            conn.execute(
                "UPDATE sessions SET baseline_json = ? WHERE id = ?",
                (json.dumps(baseline), session_id),
            )

    def add_question_marker(
        self,
        session_id: int,
        kind: str,
        question_text: str,
        bpm: float | None,
        stress_index: float | None,
    ) -> dict[str, Any]:
        """Record a timestamped question marker during an interrogation session."""
        now = datetime.now(UTC).isoformat()
        with closing(self._connect()) as conn, conn:
            cur = conn.execute(
                """
                INSERT INTO question_markers
                (session_id, created_at, kind, question_text, bpm, stress_index)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (session_id, now, kind, question_text.strip(), bpm, stress_index),
            )
            mid = int(cur.lastrowid)
        return {
            "id": mid,
            "session_id": session_id,
            "created_at": now,
            "kind": kind,
            "question_text": question_text.strip(),
            "bpm": bpm,
            "stress_index": stress_index,
        }

    def add_anomaly_event(
        self,
        session_id: int,
        stress_index: float,
        bpm: float | None,
        triggers: list[str],
        subscores: dict[str, float],
    ) -> None:
        """Log a physiological stress spike anomaly to SQLite."""
        now = datetime.now(UTC).isoformat()
        with closing(self._connect()) as conn, conn:
            conn.execute(
                """
                INSERT INTO anomaly_events
                (session_id, created_at, stress_index, bpm, triggers_json, subscores_json)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    session_id,
                    now,
                    stress_index,
                    bpm,
                    json.dumps(triggers),
                    json.dumps(subscores),
                ),
            )

    def list_sessions(self, limit: int = 20) -> list[dict[str, Any]]:
        """List recent sessions with question and anomaly counts."""
        with closing(self._connect()) as conn:
            rows = conn.execute(
                """
                SELECT s.id, s.created_at, s.subject_label, s.notes, s.baseline_json,
                       (SELECT COUNT(*) FROM question_markers q WHERE q.session_id = s.id) AS q_cnt,
                       (SELECT COUNT(*) FROM anomaly_events a WHERE a.session_id = s.id) AS a_cnt
                FROM sessions s
                ORDER BY s.id DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]

    def build_markdown_report(self, session_id: int) -> str:
        """Generate a structured forensic Markdown report for a stored session."""
        with closing(self._connect()) as conn:
            sess = conn.execute(
                "SELECT * FROM sessions WHERE id = ?",
                (session_id,),
            ).fetchone()
            if not sess:
                raise KeyError(f"Session {session_id} not found")
            questions = conn.execute(
                "SELECT * FROM question_markers WHERE session_id = ? ORDER BY id ASC",
                (session_id,),
            ).fetchall()
            anomalies = conn.execute(
                "SELECT * FROM anomaly_events WHERE session_id = ? ORDER BY id ASC",
                (session_id,),
            ).fetchall()

        base = json.loads(sess["baseline_json"] or "{}")
        lines = [
            f"# SCORPION VISION // VOIGHT-KAMPFF SESSION #{session_id}",
            f"- **Subject:** {sess['subject_label']}",
            f"- **Created (UTC):** {sess['created_at']}",
            f"- **Notes:** {sess['notes'] or 'None'}",
            "- **Disclaimer:** Physiological stress & cognitive-load telemetry only; "
            "not proof of deception.",
            "",
            "## Resting Baseline",
            f"- Resting BPM: `{base.get('bpm_mean', 'N/A')}` | "
            f"HRV RMSSD: `{base.get('hrv_mean', 'N/A')} ms`",
            f"- Blink Rate: `{base.get('blink_rate_bpm', 'N/A')}/min` | "
            f"Facial Tension: `{base.get('facial_tension_mean', 'N/A')}`",
            "",
            "## Question Timeline",
            "| Timestamp (UTC) | Type | Question | Live BPM | Stress Index |",
            "| :--- | :--- | :--- | :--- | :--- |",
        ]
        for q in questions:
            lines.append(
                f"| {q['created_at']} | {q['kind']} | {q['question_text']} | "
                f"{q['bpm'] if q['bpm'] is not None else '—'} | "
                f"{q['stress_index'] if q['stress_index'] is not None else '—'} |"
            )
        lines.extend(
            [
                "",
                "## Physiological Stress Spikes",
                "| Timestamp (UTC) | Stress Index | BPM | Trigger Signals |",
                "| :--- | :--- | :--- | :--- |",
            ]
        )
        for a in anomalies:
            trigs = ", ".join(json.loads(a["triggers_json"] or "[]")) or "Composite spike"
            lines.append(
                f"| {a['created_at']} | **{a['stress_index']}** | "
                f"{a['bpm'] if a['bpm'] is not None else '—'} | {trigs} |"
            )
        return "\n".join(lines) + "\n"
