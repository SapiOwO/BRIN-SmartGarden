"""Unit & contract tests for SmartGarden BRIN backend."""
import pytest
from fastapi.testclient import TestClient

from backend.app import app
from backend.config import MAX_PUMP_DURATION_MS
from backend.services.analysis_engine import evaluate_hydroponic_health
from backend.services.raw_logger import log_raw_event
from backend.services.serial_bridge import parse_serial_line
from backend.services.timescaledb_service import (
    TelemetryPayload,
    build_history_query,
    compute_nernst_ph,
    normalize_firmware_telemetry,
    reset_pump_cooldowns,
    stop_all_firmware_command,
    to_firmware_command,
    validate_pump_command,
)

client = TestClient(app)


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_telemetry_payload_nullable_turbidity():
    payload = TelemetryPayload(
        device_id="ESP32-AMCS-01",
        air_temp=25.3,
        air_hum=35.0,
        light_pct=71,
        water_ph=6.55,
        water_tds=26.0,
        turbidity=None,
        water_temp=22.6,
        raw_ph_mv=1580.0,
        raw_tds_v=0.06,
        raw_turb_v=None,
    )
    assert payload.turbidity is None
    assert payload.raw_turb_v is None
    assert payload.mode == "usb_bench"


def test_nernst_ph_calibration():
    # At 25°C and p1_mv=1621.0, pH should equal p1_ph=6.86
    assert compute_nernst_ph(1621.0, water_temp=25.0) == 6.86
    # At p2_mv=2117.0, pH should equal p2_ph=4.01
    assert compute_nernst_ph(2117.0, water_temp=25.0) == 4.01


def test_pump_command_safety_bounds():
    cmd = validate_pump_command("pump_1", 5000)
    assert cmd.duration == 5000

    # Immediate stop (duration == 0) must be allowed
    stop_cmd = validate_pump_command("pump_2", 0)
    assert stop_cmd.duration == 0

    # Exceeding the 30,000 ms firmware ceiling must raise ValueError
    with pytest.raises(ValueError):
        validate_pump_command("pump_1", MAX_PUMP_DURATION_MS + 1)

    # Invalid pump target must raise ValueError
    with pytest.raises(ValueError):
        validate_pump_command("pump_99", 1000)


def test_pump_endpoint_rejects_excess_duration():
    res = client.post(
        "/api/command/pump",
        json={"device_id": "ESP32-AMCS-01", "target": "pump_1", "duration": 9_000_000},
    )
    assert res.status_code == 400


def test_hydroponic_health_assessment():
    optimal = evaluate_hydroponic_health(water_ph=6.0, water_tds=650.0, water_temp=24.0)
    assert optimal.status == "optimal"
    assert optimal.health_score == 100.0

    stressed = evaluate_hydroponic_health(water_ph=8.2, water_tds=200.0, water_temp=31.0)
    assert stressed.status == "critical"
    assert stressed.health_score < 50.0
    assert len(stressed.stress_reasons) == 3


def test_ported_aiserver_endpoints():
    bat = client.get("/api/ai/battery?battery_percentage=25&pv_power=10&load_power=30")
    assert bat.status_code == 200
    assert bat.json()["risk_level"] == "high"

    scan = client.post("/api/ai/scan")
    assert scan.status_code == 200
    assert scan.json()["status"] in {"ready", "mock"}

    risk = client.get("/api/ai/risk?device_id=ESP32-AMCS-01")
    assert risk.status_code == 200


def test_history_query_timescaledb_and_fallback():
    ts_sql = build_history_query(use_timescaledb=True, bucket_interval="5m")
    assert "time_bucket('5 minutes', time)" in ts_sql

    pg_sql = build_history_query(use_timescaledb=False, bucket_interval="1h")
    assert "date_trunc('hour', time)" in pg_sql

    raw_sql = build_history_query(use_timescaledb=True, bucket_interval="raw")
    assert "time AS bucket" in raw_sql
    assert "pump_1" in raw_sql


def test_telemetry_export_csv_endpoint(monkeypatch):
    monkeypatch.setattr(
        "backend.app.fetch_telemetry_history",
        lambda device_id, bucket_interval, limit, start_date=None, end_date=None: [
            {
                "bucket": "2026-12-08T10:00:00Z",
                "device_id": device_id,
                "air_temp": 26.0,
                "air_hum": 37.0,
                "light_pct": 57,
                "water_ph": 5.03,
                "water_tds": 28.0,
                "water_temp": 22.1,
                "pump_1": 0,
                "pump_2": 0,
                "pump_3": 0,
            }
        ],
    )
    res = client.get("/api/telemetry/export.csv?device_id=ESP32-AMCS-01&bucket=raw&limit=10")
    assert res.status_code == 200
    assert "text/csv" in res.headers["content-type"]
    assert "air_temp,air_hum,light_pct,water_ph,water_tds,water_temp" in res.text
    assert "26.0,37.0,57,5.03,28.0,22.1" in res.text


def test_raw_jsonl_logger(tmp_path):
    log_file = tmp_path / "raw_telemetry.jsonl"
    log_raw_event("telemetry", {"device_id": "ESP32-AMCS-01", "water_ph": 6.2}, log_path=log_file)
    content = log_file.read_text(encoding="utf-8").strip()
    assert '"event": "telemetry"' in content
    assert '"water_ph": 6.2' in content


def test_system_check_update_endpoint():
    res_stable = client.get("/api/system/check-update?channel=stable")
    assert res_stable.status_code == 200
    body_stable = res_stable.json()
    assert body_stable["channel"] == "stable"
    assert "current_version" in body_stable
    assert "latest_version" in body_stable
    assert "published_at" in body_stable
    assert "update_available" in body_stable

    res_dev = client.get("/api/system/check-update?channel=dev")
    assert res_dev.status_code == 200
    body_dev = res_dev.json()
    assert body_dev["channel"] == "dev"
    assert "current_sha" in body_dev
    assert "latest_sha" in body_dev
    assert "commit_date" in body_dev
    assert "update_available" in body_dev


def test_firmware_telemetry_normalization_with_nulls():
    frame = {
        "temp": 25.0, "hum": None, "light": 71.4, "water_temp": None,
        "ph": 6.86, "tds": 120.0, "raw_ph_v": 1.5, "raw_tds_v": 0.15,
        "relays": [1, 0, 0, 0],
    }
    payload = normalize_firmware_telemetry(frame)
    assert payload.air_temp == 25.0
    assert payload.air_hum is None
    assert payload.water_temp is None
    assert payload.light_pct == 71
    assert payload.raw_ph_mv == 1500.0
    assert payload.pump_1 == 1 and payload.pump_2 == 0
    assert payload.turbidity is None
    assert payload.mode == "usb_serial"


def test_firmware_command_translation():
    assert to_firmware_command(validate_pump_command("pump_2", 3000)) == {
        "cmd": "PUMP", "channel": 2, "duration_ms": 3000,
    }
    assert to_firmware_command(validate_pump_command("pump_1", 0))["duration_ms"] == 0
    assert stop_all_firmware_command() == {"cmd": "STOP_ALL"}
    # 30 s firmware ceiling is enforced by the backend as well
    with pytest.raises(ValueError):
        validate_pump_command("pump_1", 30_001)


def test_serial_line_classification():
    assert parse_serial_line('{"temp":25.0,"ph":6.8,"relays":[0,0,0,0]}')[0] == "telemetry"
    assert parse_serial_line('{"ack":"STOP_ALL","relays":[0,0,0,0]}')[0] == "ack"
    assert parse_serial_line("ets Jul 29 boot noise")[0] == "ignore"
    assert parse_serial_line('{"temp":25.0,')[0] == "ignore"


def test_stop_all_endpoint():
    res = client.post("/api/actuators/stop-all")
    assert res.status_code == 200
    assert res.json()["command"] == {"cmd": "STOP_ALL"}


def test_pump_cooldown_enforcement():
    reset_pump_cooldowns()
    cmd = validate_pump_command("pump_3", 1000)
    assert cmd.duration == 1000
    with pytest.raises(ValueError, match="Cooldown active"):
        validate_pump_command("pump_3", 1000)
    # Emergency stop (duration=0) bypasses cooldown
    assert validate_pump_command("pump_3", 0).duration == 0
    reset_pump_cooldowns()


def test_fastapi_security_headers():
    res = client.get("/api/system/check-update")
    assert res.status_code == 200
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.headers["x-frame-options"] == "DENY"
    assert res.headers["referrer-policy"] == "strict-origin-when-cross-origin"
    assert res.headers["cache-control"] == "no-store"


def test_actuator_log_persistence_called(monkeypatch):
    reset_pump_cooldowns()
    logged = []
    monkeypatch.setattr(
        "backend.app.insert_actuator_log",
        lambda device_id, target, action, duration_ms, source="api": logged.append(
            (device_id, target, action, duration_ms, source)
        )
        or True,
    )
    res = client.post("/api/actuators/pump", json={"device_id": "ESP32-AMCS-01", "target": "pump_1", "duration": 1500})
    assert res.status_code == 200
    assert logged == [("ESP32-AMCS-01", "pump_1", "PUMP", 1500, "api")]
    reset_pump_cooldowns()


def test_firmware_ts_and_device_id_normalization():
    frame = {
        "device_id": "ESP32-AMCS-02",
        "ts": "2026-12-03T15:30:00",
        "temp": 26.1,
        "ph": 6.4,
        "relays": [0, 1, 0, 0],
    }
    payload = normalize_firmware_telemetry(frame)
    assert payload.device_id == "ESP32-AMCS-02"
    assert payload.air_temp == 26.1
    assert payload.pump_2 == 1


def test_parse_ver_tuple_and_dev_sha_comparison(monkeypatch):
    from backend.app import parse_ver_tuple

    assert parse_ver_tuple("v0.1.0") == parse_ver_tuple("0.1.0")
    assert not (parse_ver_tuple("v0.1.0") > parse_ver_tuple("0.1.0"))
    assert parse_ver_tuple("v0.2.1") > parse_ver_tuple("0.2.0")

    class _FakeResp:
        def __init__(self, payload):
            self.status_code = 200
            self._payload = payload

        def json(self):
            return self._payload

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def get(self, url):
            return _FakeResp(
                {
                    "sha": "ABCDEF1234567890",
                    "commit": {
                        "committer": {"date": "2026-12-07T03:00:00Z"},
                        "message": "feat: test commit\n\ndetails",
                    },
                }
            )

    monkeypatch.setattr("backend.app.httpx.Client", _FakeClient)
    monkeypatch.setenv("GIT_SHA", "1111111")
    res_diff = client.get("/api/system/check-update?channel=dev").json()
    assert res_diff["update_available"] is True
    assert res_diff["commit_date"] == "2026-12-07T03:00:00Z"


def test_insert_telemetry_idempotent_on_ts(monkeypatch):
    from backend.services import timescaledb_service as ts_svc

    inserted_rows: list[tuple[str, str]] = []

    class _FakeCursor:
        def __init__(self):
            self._found = None

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def execute(self, sql, params):
            if "SELECT 1 FROM sensor_telemetry" in sql:
                key = (params["device_id"], params["recorded_at"].isoformat())
                self._found = (1,) if key in inserted_rows else None
            elif "INSERT INTO sensor_telemetry" in sql:
                inserted_rows.append((params["device_id"], params["recorded_at"].isoformat()))

        def fetchone(self):
            return self._found

    class _FakeConn:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def cursor(self):
            return _FakeCursor()

        def commit(self):
            pass

    monkeypatch.setattr(ts_svc.psycopg, "connect", lambda *args, **kwargs: _FakeConn())
    frame = ts_svc.normalize_firmware_telemetry(
        {
            "device_id": "ESP32-AMCS-01",
            "ts": "2026-12-15T10:00:00",
            "temp": 25.5,
            "hum": 60.0,
            "light": 75.0,
            "ph": 6.1,
            "tds": 620.0,
            "relays": [0, 0, 0, 0],
        }
    )
    assert ts_svc.insert_telemetry(frame) is True
    assert ts_svc.insert_telemetry(frame) is True
    assert len(inserted_rows) == 1


def test_devices_list_and_delete(monkeypatch):
    from datetime import datetime, timedelta, timezone
    from backend import app as app_mod

    now = datetime.now(timezone.utc)
    monkeypatch.setattr(
        app_mod,
        "list_devices",
        lambda: [
            {"device_id": "SAPI-AMCS", "last_seen": now.isoformat(), "age_seconds": 2.0, "online": True},
            {
                "device_id": "ESP32-AMCS-01",
                "last_seen": (now - timedelta(minutes=10)).isoformat(),
                "age_seconds": 600.0,
                "online": False,
            },
        ],
    )
    res = client.get("/api/devices")
    assert res.status_code == 200
    items = {d["device_id"]: d for d in res.json()}
    assert items["SAPI-AMCS"]["online"] is True
    assert items["ESP32-AMCS-01"]["online"] is False

    monkeypatch.setattr(app_mod, "delete_device", lambda dev_id: 5 if dev_id == "ESP32-AMCS-01" else 0)
    del_res = client.delete("/api/devices/ESP32-AMCS-01")
    assert del_res.status_code == 200
    assert del_res.json()["deleted_rows"] == 5
