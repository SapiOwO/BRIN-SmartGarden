"""TimescaleDB & pgvector service replacing legacy InfluxDB Flux queries."""
from __future__ import annotations

import logging
from typing import Any
from pydantic import BaseModel, Field

try:
    import psycopg
    from psycopg.rows import dict_row
except ImportError:  # pragma: no cover
    psycopg = None  # type: ignore
    dict_row = None  # type: ignore

from backend.config import DATABASE_URL, MAX_PUMP_DURATION_MS, VALID_PUMP_TARGETS

logger = logging.getLogger(__name__)


class TelemetryPayload(BaseModel):
    """Unified dual-transport JSON telemetry contract (USB Serial & MQTT)."""

    device_id: str = "ESP32-AMCS-01"
    preset: str = "Default"
    air_temp: float | None = None
    air_hum: float | None = None
    light_pct: int | None = None
    water_ph: float | None = None
    water_tds: float | None = None
    turbidity: float | None = None  # Optional A2 sensor (nullable)
    water_temp: float | None = None
    raw_ph_mv: float | None = None
    raw_tds_v: float | None = None
    raw_turb_v: float | None = None  # Optional A2 raw voltage (nullable)
    rssi: int | None = None
    pump_1: int = 0
    pump_2: int = 0
    pump_3: int = 0
    pump_4: int = 0
    mode: str = "usb_bench"


class PumpCommand(BaseModel):
    """Manual relay override command with hardware safety bounds."""

    action: str = "manual_pump"
    target: str
    duration: int = Field(ge=0, le=MAX_PUMP_DURATION_MS)


def validate_pump_command(target: str, duration: int) -> PumpCommand:
    """Validate pump target and enforce [0, 7200000] ms safety cap."""
    if target not in VALID_PUMP_TARGETS:
        raise ValueError(f"Invalid pump target '{target}'. Must be one of {sorted(VALID_PUMP_TARGETS)}.")
    if duration < 0 or duration > MAX_PUMP_DURATION_MS:
        raise ValueError(f"Duration {duration} ms exceeds safety bounds [0, {MAX_PUMP_DURATION_MS}].")
    return PumpCommand(action="manual_pump", target=target, duration=duration)


def compute_nernst_ph(
    raw_ph_mv: float,
    water_temp: float = 25.0,
    p1_ph: float = 6.86,
    p1_mv: float = 1621.0,
    p2_ph: float = 4.01,
    p2_mv: float = 2117.0,
) -> float:
    """Compute temperature-compensated pH using 2-point calibration and Nernst slope."""
    if p1_mv == p2_mv:
        return round(p1_ph, 2)
    slope_25c = (p2_ph - p1_ph) / (p2_mv - p1_mv)
    temp_factor = (water_temp + 273.15) / 298.15
    ph = p1_ph + (raw_ph_mv - p1_mv) * slope_25c * temp_factor
    return round(max(0.0, min(14.0, ph)), 2)


def insert_telemetry(payload: TelemetryPayload) -> bool:
    """Insert a validated telemetry reading into the TimescaleDB hypertable."""
    if psycopg is None:
        return False
    sql = """
        INSERT INTO sensor_telemetry (
            device_id, preset, air_temp, air_hum, light_pct,
            water_ph, water_tds, turbidity, water_temp,
            raw_ph_mv, raw_tds_v, raw_turb_v, rssi,
            pump_1, pump_2, pump_3, pump_4, mode
        ) VALUES (
            %(device_id)s, %(preset)s, %(air_temp)s, %(air_hum)s, %(light_pct)s,
            %(water_ph)s, %(water_tds)s, %(turbidity)s, %(water_temp)s,
            %(raw_ph_mv)s, %(raw_tds_v)s, %(raw_turb_v)s, %(rssi)s,
            %(pump_1)s, %(pump_2)s, %(pump_3)s, %(pump_4)s, %(mode)s
        );
    """
    try:
        with psycopg.connect(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(sql, payload.model_dump())
            conn.commit()
        return True
    except Exception as exc:
        logger.warning("TimescaleDB insert skipped/failed: %s", exc)
        return False


def fetch_latest_telemetry(device_id: str = "ESP32-AMCS-01") -> dict[str, Any] | None:
    """Fetch the most recent telemetry row for a device."""
    if psycopg is None:
        return None
    sql = """
        SELECT * FROM sensor_telemetry
        WHERE device_id = %s
        ORDER BY time DESC
        LIMIT 1;
    """
    try:
        with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
            with conn.cursor() as cur:
                cur.execute(sql, (device_id,))
                return cur.fetchone()
    except Exception as exc:
        logger.warning("TimescaleDB query failed: %s", exc)
        return None


def has_timescaledb_extension() -> bool:
    """Detect whether the timescaledb extension is installed in pg_extension."""
    if psycopg is None:
        return False
    try:
        with psycopg.connect(DATABASE_URL, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1 FROM pg_extension WHERE extname = 'timescaledb';")
                return cur.fetchone() is not None
    except Exception:
        return False


def build_history_query(use_timescaledb: bool) -> str:
    """Return time_bucket() SQL when TimescaleDB is active, else standard date_trunc()."""
    bucket_expr = (
        "time_bucket(%s::interval, time)"
        if use_timescaledb
        else "date_trunc('hour', time)"
    )
    return f"""
        SELECT
            {bucket_expr} AS bucket,
            AVG(air_temp) AS air_temp,
            AVG(air_hum) AS air_hum,
            AVG(light_pct) AS light_pct,
            AVG(water_ph) AS water_ph,
            AVG(water_tds) AS water_tds,
            AVG(water_temp) AS water_temp
        FROM sensor_telemetry
        WHERE device_id = %s
        GROUP BY bucket
        ORDER BY bucket DESC
        LIMIT %s;
    """


def fetch_telemetry_history(
    device_id: str = "ESP32-AMCS-01",
    bucket_interval: str = "5 minutes",
    limit: int = 100,
) -> list[dict[str, Any]]:
    """Fetch time-bucketed historical averages with automatic date_trunc fallback."""
    if psycopg is None:
        return []
    use_ts = has_timescaledb_extension()
    sql = build_history_query(use_ts)
    params = (bucket_interval, device_id, limit) if use_ts else (device_id, limit)
    try:
        with psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute(sql, params)
                return list(cur.fetchall())
    except Exception as exc:
        logger.warning("Telemetry history query failed: %s", exc)
        return []
