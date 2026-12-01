"""Raw JSONL wire logger for telemetry packets, WebSocket frames, and pump commands."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

LOG_DIR = Path(__file__).resolve().parents[2] / "logs"
RAW_TELEMETRY_LOG = LOG_DIR / "raw_telemetry.jsonl"


def log_raw_event(event_type: str, payload: dict[str, Any], log_path: Path | None = None) -> None:
    """Append a timestamped JSONL record to logs/raw_telemetry.jsonl."""
    target = log_path or RAW_TELEMETRY_LOG
    target.parent.mkdir(parents=True, exist_ok=True)
    record = {
        "ts": datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
        "event": event_type,
        "payload": payload,
    }
    with target.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, default=str) + "\n")
