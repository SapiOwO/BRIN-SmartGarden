"""USB Serial (115200 bps) JSON bridge for tethered ESP32 bench testing."""
from __future__ import annotations

import json
import logging
import threading
from typing import Any, Callable

try:
    import serial
except ImportError:  # pragma: no cover
    serial = None  # type: ignore

from backend.config import SERIAL_BAUD, SERIAL_PORT
from backend.services.raw_logger import log_raw_event
from backend.services.timescaledb_service import (
    TelemetryPayload,
    insert_telemetry,
    normalize_firmware_telemetry,
)

logger = logging.getLogger(__name__)


def parse_serial_line(raw_line: str) -> tuple[str, dict[str, Any] | None]:
    """Classify a serial line as 'telemetry', 'ack', or 'ignore'.

    Telemetry frames carry sensor keys, ack frames carry an "ack" key, and anything
    else (boot noise, partial lines, invalid JSON) is ignored.
    """
    line = raw_line.strip()
    if not line.startswith("{"):
        return "ignore", None
    try:
        data = json.loads(line)
    except json.JSONDecodeError:
        return "ignore", None
    if not isinstance(data, dict):
        return "ignore", None
    if "ack" in data:
        return "ack", data
    if any(key in data for key in ("temp", "ph", "relays", "air_temp", "water_ph")):
        return "telemetry", data
    return "ignore", None


class SerialBridge:
    """Reads newline-delimited JSON telemetry from ESP32 USB Serial."""

    def __init__(self, on_telemetry: Callable[[TelemetryPayload], None] | None = None):
        self._on_telemetry = on_telemetry
        self._ser = None
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        """Open the configured serial port and start the reader thread."""
        if not SERIAL_PORT or serial is None:
            return
        try:
            self._ser = serial.Serial(SERIAL_PORT, SERIAL_BAUD, timeout=1.0)
            self._stop_event.clear()
            self._thread = threading.Thread(target=self._read_loop, daemon=True)
            self._thread.start()
            logger.info("Serial bridge listening on %s @ %s bps", SERIAL_PORT, SERIAL_BAUD)
        except Exception as exc:
            logger.warning("Serial bridge could not open %s: %s", SERIAL_PORT, exc)

    def stop(self) -> None:
        """Stop the reader thread and close the serial port."""
        self._stop_event.set()
        if self._ser is not None:
            self._ser.close()
            self._ser = None

    def send_command(self, command: dict[str, Any]) -> bool:
        """Write a newline-delimited firmware JSON command (e.g. {"cmd":"PUMP",...})."""
        if self._ser is None or not self._ser.is_open:
            return False
        line = json.dumps(command, separators=(",", ":")) + "\n"
        self._ser.write(line.encode("utf-8"))
        return True

    def _read_loop(self) -> None:
        while not self._stop_event.is_set() and self._ser is not None:
            try:
                raw_line = self._ser.readline().decode("utf-8", errors="ignore")
                kind, data = parse_serial_line(raw_line)
                if kind == "ack" and data is not None:
                    log_raw_event("serial_ack", data)
                elif kind == "telemetry" and data is not None:
                    payload = normalize_firmware_telemetry(data)
                    insert_telemetry(payload)
                    if self._on_telemetry is not None:
                        self._on_telemetry(payload)
            except Exception as exc:
                logger.debug("Serial parse skip: %s", exc)
