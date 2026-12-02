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

SERIAL_PORT = os.getenv("SERIAL_PORT", "")
SERIAL_BAUD = int(os.getenv("SERIAL_BAUD", "115200"))

# Must match MAX_PUMP_MS in firmware/AMCS-DigitalTwin.ino (30 s hardware ceiling)
MAX_PUMP_DURATION_MS = 30_000
VALID_PUMP_TARGETS = {"pump_1", "pump_2", "pump_3", "pump_4"}
