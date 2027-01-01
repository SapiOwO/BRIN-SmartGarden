"""MQTT-to-TimescaleDB & WebSocket bridge for SmartGarden AMCS."""
from __future__ import annotations

import json
import logging
from typing import Callable

try:
    import paho.mqtt.client as mqtt
except ImportError:  # pragma: no cover
    mqtt = None  # type: ignore

from backend.config import (
    MQTT_BROKER,
    MQTT_CA_CERT,
    MQTT_CLIENT_CERT,
    MQTT_CLIENT_ID,
    MQTT_CLIENT_KEY,
    MQTT_ENABLED,
    MQTT_PASS,
    MQTT_PORT,
    MQTT_USER,
)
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
            print("[MQTT] paho-mqtt is NOT installed in .venv! Run: pip install paho-mqtt")
            logger.warning("paho-mqtt is not installed; MQTT bridge disabled.")
            return
        client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=MQTT_CLIENT_ID)
        if MQTT_USER:
            client.username_pw_set(MQTT_USER, MQTT_PASS or None)
        if MQTT_CA_CERT:
            client.tls_set(
                ca_certs=MQTT_CA_CERT,
                certfile=MQTT_CLIENT_CERT or None,
                keyfile=MQTT_CLIENT_KEY or None,
            )
            client.tls_insecure_set(True)
        client.on_connect = self._handle_connect
        client.on_disconnect = self._handle_disconnect
        client.on_message = self._handle_message
        try:
            print(f"[MQTT] Connecting to {MQTT_BROKER}:{MQTT_PORT} as {MQTT_CLIENT_ID}...")
            client.connect_async(MQTT_BROKER, MQTT_PORT, keepalive=60)
            client.loop_start()
            self._client = client
        except Exception as exc:
            print(f"[MQTT] Bridge failed to start: {exc}")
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
        print(f"[MQTT] Connected to {MQTT_BROKER}:{MQTT_PORT} rc={reason_code}")
        logger.info("Connected to MQTT broker (%s:%s), rc=%s", MQTT_BROKER, MQTT_PORT, reason_code)
        client.subscribe(TELEMETRY_TOPIC, qos=0)

    def _handle_disconnect(self, client, userdata, flags, reason_code, properties=None) -> None:
        print(f"[MQTT] Disconnected from {MQTT_BROKER}:{MQTT_PORT} rc={reason_code}")

    def _handle_message(self, client, userdata, msg) -> None:
        try:
            print(f"[MQTT] RX {msg.topic}")
            raw = json.loads(msg.payload.decode("utf-8"))
            payload = normalize_firmware_telemetry(raw)
            insert_telemetry(payload)
            if self._on_telemetry is not None:
                self._on_telemetry(payload)
        except Exception as exc:
            print(f"[MQTT] Invalid telemetry on {msg.topic}: {exc}")
            logger.warning("Invalid MQTT telemetry on %s: %s", msg.topic, exc)
