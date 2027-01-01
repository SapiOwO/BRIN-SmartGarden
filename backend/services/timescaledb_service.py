"""TimescaleDB & pgvector service replacing legacy InfluxDB Flux queries."""
from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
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
    ts: str | None = None


class PumpCommand(BaseModel):
    """Manual relay override command with hardware safety bounds."""

    action: str = "manual_pump"
    target: str
    duration: int = Field(ge=0, le=MAX_PUMP_DURATION_MS)


COOLDOWN_MS = 2000
_last_pump_trigger_ms: dict[str, float] = {}


def reset_pump_cooldowns() -> None:
    """Clear per-channel cooldown state (used by unit tests)."""
    _last_pump_trigger_ms.clear()


def validate_pump_command(target: str, duration: int) -> PumpCommand:
    """Validate pump target, [0, MAX_PUMP_DURATION_MS] cap, and 2 s per-channel cooldown."""
    if target not in VALID_PUMP_TARGETS:
        raise ValueError(f"Invalid pump target '{target}'. Must be one of {sorted(VALID_PUMP_TARGETS)}.")
    if duration < 0 or duration > MAX_PUMP_DURATION_MS:
        raise ValueError(f"Duration {duration} ms exceeds safety bounds [0, {MAX_PUMP_DURATION_MS}].")
    if duration > 0:
        now_ms = time.monotonic() * 1000.0
        last_ms = _last_pump_trigger_ms.get(target)
        if last_ms is not None and (now_ms - last_ms) < COOLDOWN_MS:
            raise ValueError(f"Cooldown active for '{target}' (minimum {COOLDOWN_MS} ms between triggers).")
        _last_pump_trigger_ms[target] = now_ms
    return PumpCommand(action="manual_pump", target=target, duration=duration)


def insert_actuator_log(
    device_id: str,
    target: str,
    action: str,
    duration_ms: int,
    source: str = "api",
) -> bool:
    """Persist an actuator command event into actuator_logs."""
    if psycopg is None:
        return False
    sql = """
        INSERT INTO actuator_logs (device_id, target, action, duration_ms, source)
        VALUES (%s, %s, %s, %s, %s);
    """
    try:
        with psycopg.connect(DATABASE_URL, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute(sql, (device_id, target, action, duration_ms, source))
            conn.commit()
        return True
    except Exception as exc:
        logger.warning("Actuator log insert skipped/failed: %s", exc)
        return False


def to_firmware_command(command: PumpCommand) -> dict[str, Any]:
    """Translate a validated PumpCommand into the firmware wire format.

    Example: pump_1 / 3000 ms -> {"cmd": "PUMP", "channel": 1, "duration_ms": 3000}.
    A duration of 0 stops only that channel on the ESP32.
    """
    channel = int(command.target.split("_")[1])
    return {"cmd": "PUMP", "channel": channel, "duration_ms": command.duration}


def stop_all_firmware_command() -> dict[str, Any]:
    """Return the firmware wire format for an immediate all-relay stop."""
    return {"cmd": "STOP_ALL"}


def normalize_firmware_telemetry(raw: dict[str, Any], device_id: str = "ESP32-AMCS-01") -> TelemetryPayload:
    """Convert a firmware frame (or an already-normalized frame) into TelemetryPayload.

    Firmware keys: temp, hum, light, water_temp, ph, tds, raw_ph_v, raw_tds_v, relays[4].
    JSON null values are preserved as None so missing sensors never break ingestion.
    """
    if "air_temp" in raw or "water_ph" in raw:
        return TelemetryPayload.model_validate({"device_id": device_id, **raw})

    relays = raw.get("relays") or [0, 0, 0, 0]
    relays = (list(relays) + [0, 0, 0, 0])[:4]
    raw_ph_v = raw.get("raw_ph_v")
    light = raw.get("light")
    return TelemetryPayload(
        device_id=raw.get("device_id", device_id),
        air_temp=raw.get("temp"),
        air_hum=raw.get("hum"),
        light_pct=None if light is None else int(round(light)),
        water_ph=raw.get("ph"),
        water_tds=raw.get("tds"),
        water_temp=raw.get("water_temp"),
        raw_ph_mv=None if raw_ph_v is None else round(raw_ph_v * 1000.0, 1),
        raw_tds_v=raw.get("raw_tds_v"),
        pump_1=int(relays[0]),
        pump_2=int(relays[1]),
        pump_3=int(relays[2]),
        pump_4=int(relays[3]),
        mode="usb_serial",
        ts=raw.get("ts"),
    )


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


def _parse_recorded_at(ts: str | None) -> datetime | None:
    """Parse firmware ISO-8601 timestamp, ignoring unset 1970 RTC epoch."""
    if not ts or ts.startswith("1970-01-01"):
        return None
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


def insert_telemetry(payload: TelemetryPayload) -> bool:
    """Insert a validated telemetry reading into the TimescaleDB hypertable (idempotent on ts)."""
    if psycopg is None:
        return False
    recorded_at = _parse_recorded_at(payload.ts)
    params = payload.model_dump()
    params["recorded_at"] = recorded_at
    check_sql = """
        SELECT 1 FROM sensor_telemetry
        WHERE device_id = %(device_id)s AND time = %(recorded_at)s
        LIMIT 1;
    """
    sql_with_ts = """
        INSERT INTO sensor_telemetry (
            time, device_id, preset, air_temp, air_hum, light_pct,
            water_ph, water_tds, turbidity, water_temp,
            raw_ph_mv, raw_tds_v, raw_turb_v, rssi,
            pump_1, pump_2, pump_3, pump_4, mode
        ) VALUES (
            %(recorded_at)s, %(device_id)s, %(preset)s, %(air_temp)s, %(air_hum)s, %(light_pct)s,
            %(water_ph)s, %(water_tds)s, %(turbidity)s, %(water_temp)s,
            %(raw_ph_mv)s, %(raw_tds_v)s, %(raw_turb_v)s, %(rssi)s,
            %(pump_1)s, %(pump_2)s, %(pump_3)s, %(pump_4)s, %(mode)s
        );
    """
    sql_now = """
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
        with psycopg.connect(DATABASE_URL, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                if recorded_at is not None:
                    cur.execute(check_sql, params)
                    if cur.fetchone() is not None:
                        return True
                    cur.execute(sql_with_ts, params)
                else:
                    cur.execute(sql_now, params)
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
        with psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=2) as conn:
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


_BUCKET_MAP: dict[str, tuple[str, str]] = {
    "raw": ("raw", "second"),
    "5m": ("5 minutes", "minute"),
    "5 minutes": ("5 minutes", "minute"),
    "10m": ("10 minutes", "minute"),
    "15m": ("15 minutes", "minute"),
    "30m": ("30 minutes", "minute"),
    "1h": ("1 hour", "hour"),
    "1 hour": ("1 hour", "hour"),
    "1d": ("1 day", "day"),
    "1 day": ("1 day", "day"),
    "1w": ("7 days", "week"),
    "1mo": ("30 days", "month"),
}


def build_history_query(use_timescaledb: bool, bucket_interval: str = "5m") -> str:
    """Query raw rows, time_bucket() when TimescaleDB is active, or date_trunc() fallback."""
    ts_interval, trunc_unit = _BUCKET_MAP.get(bucket_interval.lower().strip(), ("5 minutes", "minute"))
    if ts_interval == "raw":
        return """
        SELECT
            time AS bucket,
            device_id,
            air_temp,
            air_hum,
            light_pct,
            water_ph,
            water_tds,
            water_temp,
            pump_1,
            pump_2,
            pump_3
        FROM sensor_telemetry
        WHERE device_id = %s
        ORDER BY time DESC
        LIMIT %s;
    """
    if use_timescaledb:
        return f"""
        SELECT
            time_bucket('{ts_interval}', time) AS bucket,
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
    if ts_interval in {"5 minutes", "10 minutes", "15 minutes", "30 minutes"}:
        mins = int(ts_interval.split()[0])
        bucket_expr = (
            f"date_trunc('hour', time) + INTERVAL '{mins} minutes' * FLOOR(EXTRACT(MINUTE FROM time) / {mins})"
        )
    else:
        bucket_expr = f"date_trunc('{trunc_unit}', time)"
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
    bucket_interval: str = "5m",
    limit: int = 100,
    start_date: str | None = None,
    end_date: str | None = None,
) -> list[dict[str, Any]]:
    """Fetch raw or time-bucketed historical averages with optional date range."""
    if psycopg is None:
        return []
    use_ts = has_timescaledb_extension()
    sql = build_history_query(use_ts, bucket_interval=bucket_interval)
    where_extra = ""
    params: list[Any] = [device_id]
    if start_date:
        where_extra += " AND time >= %s::date"
        params.append(start_date)
    if end_date:
        where_extra += " AND time < (%s::date + INTERVAL '1 day')"
        params.append(end_date)
    if where_extra:
        sql = sql.replace("WHERE device_id = %s", f"WHERE device_id = %s{where_extra}")
    params.append(limit)
    try:
        with psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute(sql, tuple(params))
                return list(cur.fetchall())
    except Exception as exc:
        logger.warning("Telemetry history query failed: %s", exc)
        return []


def list_devices() -> list[dict[str, Any]]:
    """Return distinct device_id rows with last_seen ISO timestamp, age_seconds, and online flag (<= 20s)."""
    if psycopg is None:
        return []
    sql = """
        SELECT device_id, MAX(time) AS last_seen
        FROM sensor_telemetry
        GROUP BY device_id
        ORDER BY last_seen DESC;
    """
    try:
        with psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute(sql)
                rows = list(cur.fetchall())
        now = datetime.now(timezone.utc)
        out: list[dict[str, Any]] = []
        for r in rows:
            ls = r["last_seen"]
            if ls is None:
                continue
            if ls.tzinfo is None:
                ls = ls.replace(tzinfo=timezone.utc)
            age = max(0.0, (now - ls).total_seconds())
            out.append(
                {
                    "device_id": r["device_id"],
                    "last_seen": ls.isoformat(),
                    "age_seconds": round(age, 1),
                    "online": age <= 20.0,
                }
            )
        return out
    except Exception as exc:
        logger.warning("List devices query failed: %s", exc)
        return []


def delete_device(device_id: str) -> int:
    """Delete all stored telemetry rows for a given device_id."""
    if psycopg is None:
        return 0
    try:
        with psycopg.connect(DATABASE_URL, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM sensor_telemetry WHERE device_id = %s;", (device_id,))
                deleted = cur.rowcount or 0
            conn.commit()
        return deleted
    except Exception as exc:
        logger.warning("Delete device failed: %s", exc)
        return 0
