"""MQTT-to-TimescaleDB & WebSocket bridge for SmartGarden AMCS."""
from __future__ import annotations

import json
import logging
from typing import Callable

try:
    import paho.mqtt.client as mqtt
except ImportError:  # pragma: no cover
    mqtt = None  # type: ignore

from backend.config import MQTT_BROKER, MQTT_ENABLED, MQTT_PORT
from backend.services.timescaledb_service import (
    TelemetryPayload,
    insert_telemetry,
    normalize_firmware_telemetry,
)

logger = logging.getLogger(__name__)

TELEMETRY_TOPIC = "brin/water/+/up/telemetry"


class MqttBridge:
    """Subscribes to ESP32 MQTT telemetry and dispatches downstream commands."""

    def __init__(self, on_telemetry: Callable[[TelemetryPayload], None] | None = None):
        self._on_telemetry = on_telemetry
        self._client = None

    def start(self) -> None:
        """Connect to the Mosquitto broker and start the background network loop."""
        if not MQTT_ENABLED:
            logger.info("MQTT_ENABLED=false; skipping MQTT broker connection.")
            return
        if mqtt is None:
            logger.warning("paho-mqtt is not installed; MQTT bridge disabled.")
            return
        client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
        client.on_connect = self._handle_connect
        client.on_message = self._handle_message
        try:
            client.connect_async(MQTT_BROKER, MQTT_PORT, keepalive=60)
            client.loop_start()
            self._client = client
        except Exception as exc:
            logger.warning("MQTT bridge failed to start: %s", exc)

    def stop(self) -> None:
        """Gracefully disconnect from the MQTT broker."""
        if self._client is not None:
            self._client.loop_stop()
            self._client.disconnect()
            self._client = None

    def publish_command(self, device_id: str, command: dict) -> bool:
        """Publish a firmware-format command to brin/water/{device_id}/down/cmd."""
        if self._client is None:
            return False
        topic = f"brin/water/{device_id}/down/cmd"
        payload = json.dumps(command, separators=(",", ":"))
        info = self._client.publish(topic, payload, qos=1)
        return info.rc == 0

    def _handle_connect(self, client, userdata, flags, reason_code, properties=None) -> None:
        logger.info("Connected to MQTT broker (%s:%s), rc=%s", MQTT_BROKER, MQTT_PORT, reason_code)
        client.subscribe(TELEMETRY_TOPIC, qos=0)

    def _handle_message(self, client, userdata, msg) -> None:
        try:
            raw = json.loads(msg.payload.decode("utf-8"))
            payload = normalize_firmware_telemetry(raw)
            insert_telemetry(payload)
            if self._on_telemetry is not None:
                self._on_telemetry(payload)
        except Exception as exc:
            logger.warning("Invalid MQTT telemetry on %s: %s", msg.topic, exc)
