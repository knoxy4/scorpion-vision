"""Configuration loader with strict localhost defaults and .env support."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv(env_path: Path) -> None:
    """Load key=value pairs from a local .env file without overriding existing env vars.

    Args:
        env_path: Path to the .env file.
    """
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


@dataclass(frozen=True)
class Settings:
    """Runtime settings for Scorpion Vision."""

    host: str
    port: int
    allowed_origins: list[str]
    data_dir: Path
    db_path: Path
    eulerian_dir: Path


def get_settings() -> Settings:
    """Construct validated application settings and ensure local data directories exist.

    Returns:
        Populated Settings instance.
    """
    _load_dotenv(PROJECT_ROOT / ".env")
    host = os.getenv("SCORPION_VISION_HOST", "127.0.0.1")
    port = int(os.getenv("SCORPION_VISION_PORT", "8765"))
    origins_raw = os.getenv(
        "SCORPION_VISION_ORIGINS",
        f"http://127.0.0.1:{port},http://localhost:{port}",
    )
    allowed_origins = [o.strip() for o in origins_raw.split(",") if o.strip()]

    data_dir = PROJECT_ROOT / "data"
    eulerian_dir = data_dir / "eulerian_outputs"
    data_dir.mkdir(parents=True, exist_ok=True)
    eulerian_dir.mkdir(parents=True, exist_ok=True)

    return Settings(
        host=host,
        port=port,
        allowed_origins=allowed_origins,
        data_dir=data_dir,
        db_path=data_dir / "scorpion_vision.db",
        eulerian_dir=eulerian_dir,
    )
