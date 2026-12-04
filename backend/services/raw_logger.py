"""Raw JSONL wire logger with RotatingFileHandler (10 MB x 5 backups)."""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any

LOG_DIR = Path(__file__).resolve().parents[2] / "logs"
RAW_TELEMETRY_LOG = LOG_DIR / "raw_telemetry.jsonl"
MAX_BYTES = 10_485_760
BACKUP_COUNT = 5

_loggers: dict[Path, logging.Logger] = {}


def _get_jsonl_logger(target: Path) -> logging.Logger:
    if target in _loggers:
        return _loggers[target]
    target.parent.mkdir(parents=True, exist_ok=True)
    logger = logging.getLogger(f"raw_jsonl.{target}")
    logger.setLevel(logging.INFO)
    logger.propagate = False
    if not logger.handlers:
        handler = RotatingFileHandler(
            target, maxBytes=MAX_BYTES, backupCount=BACKUP_COUNT, encoding="utf-8"
        )
        handler.setFormatter(logging.Formatter("%(message)s"))
        logger.addHandler(handler)
    _loggers[target] = logger
    return logger


def log_raw_event(event_type: str, payload: dict[str, Any], log_path: Path | None = None) -> None:
    """Append a timestamped JSONL record to logs/raw_telemetry.jsonl."""
    target = log_path or RAW_TELEMETRY_LOG
    record = {
        "ts": datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
        "event": event_type,
        "payload": payload,
    }
    _get_jsonl_logger(target).info(json.dumps(record, default=str))
