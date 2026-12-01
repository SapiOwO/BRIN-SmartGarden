"""Periodic analytics scheduler (ported from AIServer)."""
from __future__ import annotations

import logging
from typing import Any

from backend.services.analysis_engine import evaluate_hydroponic_health
from backend.services.timescaledb_service import fetch_latest_telemetry

logger = logging.getLogger(__name__)


def run_periodic_risk_check(device_id: str = "ESP32-AMCS-01") -> dict[str, Any]:
    """Evaluate latest telemetry from TimescaleDB and return health summary."""
    latest = fetch_latest_telemetry(device_id)
    if not latest:
        return {"device_id": device_id, "status": "no_data", "health_score": None}

    assessment = evaluate_hydroponic_health(
        water_ph=latest.get("water_ph"),
        water_tds=latest.get("water_tds"),
        water_temp=latest.get("water_temp"),
    )
    return {
        "device_id": device_id,
        "status": assessment.status,
        "health_score": assessment.health_score,
        "stress_reasons": assessment.stress_reasons,
    }
