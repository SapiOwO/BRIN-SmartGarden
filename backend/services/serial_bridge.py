"""USB Serial (115200 bps) JSON bridge for tethered ESP32 bench testing."""
from __future__ import annotations

import json
import logging
import threading
from typing import Callable

try:
    import serial
except ImportError:  # pragma: no cover
    serial = None  # type: ignore

from backend.config import SERIAL_BAUD, SERIAL_PORT
from backend.services.timescaledb_service import (
    PumpCommand,
    TelemetryPayload,
    insert_telemetry,
)

logger = logging.getLogger(__name__)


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

    def send_command(self, command: PumpCommand) -> bool:
        """Write a newline-delimited JSON command to the ESP32 over USB Serial."""
        if self._ser is None or not self._ser.is_open:
            return False
        line = command.model_dump_json() + "\n"
        self._ser.write(line.encode("utf-8"))
        return True

    def _read_loop(self) -> None:
        while not self._stop_event.is_set() and self._ser is not None:
            try:
                raw_line = self._ser.readline().decode("utf-8", errors="ignore").strip()
                if not raw_line or not raw_line.startswith("{"):
                    continue
                data = json.loads(raw_line)
                payload = TelemetryPayload.model_validate(data)
                insert_telemetry(payload)
                if self._on_telemetry is not None:
                    self._on_telemetry(payload)
            except Exception as exc:
                logger.debug("Serial parse skip: %s", exc)
