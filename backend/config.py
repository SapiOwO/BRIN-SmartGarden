"""Backend configuration loaded from environment variables (Local-First defaults)."""
import os
from dotenv import load_dotenv

load_dotenv()

POSTGRES_USER = os.getenv("POSTGRES_USER", "postgres")
POSTGRES_PASSWORD = os.getenv("POSTGRES_PASSWORD", "postgres")
POSTGRES_DB = os.getenv("POSTGRES_DB", "smartgarden_twin")
POSTGRES_HOST = os.getenv("POSTGRES_HOST", "localhost")
POSTGRES_PORT = int(os.getenv("POSTGRES_PORT", "5432"))

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    f"postgresql://{POSTGRES_USER}:{POSTGRES_PASSWORD}"
    f"@{POSTGRES_HOST}:{POSTGRES_PORT}/{POSTGRES_DB}",
)

MQTT_ENABLED = os.getenv("MQTT_ENABLED", "false").lower() in {"1", "true", "yes"}
MQTT_BROKER = os.getenv("MQTT_BROKER", "localhost")
MQTT_PORT = int(os.getenv("MQTT_PORT", "1883"))
MQTT_USER = os.getenv("MQTT_USER", "")
MQTT_PASS = os.getenv("MQTT_PASS", "")
MQTT_CLIENT_ID = os.getenv("MQTT_CLIENT_ID", "smartgarden-web-listener")
MQTT_CA_CERT = os.getenv("MQTT_CA_CERT", "")
MQTT_CLIENT_CERT = os.getenv("MQTT_CLIENT_CERT", "")
MQTT_CLIENT_KEY = os.getenv("MQTT_CLIENT_KEY", "")

SERIAL_PORT = os.getenv("SERIAL_PORT", "")
SERIAL_BAUD = int(os.getenv("SERIAL_BAUD", "115200"))

# Must match MAX_PUMP_MS in firmware/AMCS-DigitalTwin.ino (30 s hardware ceiling)
MAX_PUMP_DURATION_MS = 30_000
VALID_PUMP_TARGETS = {"pump_1", "pump_2", "pump_3", "pump_4"}
