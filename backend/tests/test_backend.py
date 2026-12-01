"""Unit & contract tests for SmartGarden BRIN backend."""
import pytest
from fastapi.testclient import TestClient

from backend.app import app
from backend.config import MAX_PUMP_DURATION_MS
from backend.services.analysis_engine import evaluate_hydroponic_health
from backend.services.raw_logger import log_raw_event
from backend.services.timescaledb_service import (
    TelemetryPayload,
    build_history_query,
    compute_nernst_ph,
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

    # Exceeding 7,200,000 ms must raise ValueError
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
    ts_sql = build_history_query(use_timescaledb=True)
    assert "time_bucket(" in ts_sql

    pg_sql = build_history_query(use_timescaledb=False)
    assert "date_trunc('hour', time)" in pg_sql


def test_raw_jsonl_logger(tmp_path):
    log_file = tmp_path / "raw_telemetry.jsonl"
    log_raw_event("telemetry", {"device_id": "ESP32-AMCS-01", "water_ph": 6.2}, log_path=log_file)
    content = log_file.read_text(encoding="utf-8").strip()
    assert '"event": "telemetry"' in content
    assert '"water_ph": 6.2' in content


def test_system_check_update_endpoint():
    res = client.get("/api/system/check-update")
    assert res.status_code == 200
    body = res.json()
    assert "current_version" in body
    assert "latest_version" in body
    assert "update_available" in body
