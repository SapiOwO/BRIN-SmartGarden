"""Agronomy & hydroponic health analysis engine (ported from AIServer)."""
from __future__ import annotations

from dataclasses import dataclass


@dataclass
class HealthAssessment:
    """Represents plant health score (0-100) and stress classification."""

    health_score: float
    status: str  # "optimal" | "warning" | "critical"
    stress_reasons: list[str]


def evaluate_hydroponic_health(
    water_ph: float | None,
    water_tds: float | None,
    water_temp: float | None,
    ph_min: float = 5.5,
    ph_max: float = 6.5,
    tds_min: float = 500.0,
    tds_max: float = 800.0,
    water_temp_max: float = 28.0,
) -> HealthAssessment:
    """Compute a 0-100 hydroponic health score from water quality telemetry."""
    score = 100.0
    reasons: list[str] = []

    if water_ph is not None:
        if water_ph < ph_min:
            score -= min(40.0, (ph_min - water_ph) * 25.0)
            reasons.append(f"Low pH ({water_ph:.2f} < {ph_min})")
        elif water_ph > ph_max:
            score -= min(40.0, (water_ph - ph_max) * 25.0)
            reasons.append(f"High pH ({water_ph:.2f} > {ph_max})")

    if water_tds is not None:
        if water_tds < tds_min:
            score -= min(30.0, ((tds_min - water_tds) / tds_min) * 35.0)
            reasons.append(f"Low TDS ({water_tds:.0f} < {tds_min:.0f} ppm)")
        elif water_tds > tds_max:
            score -= min(30.0, ((water_tds - tds_max) / tds_max) * 35.0)
            reasons.append(f"High TDS ({water_tds:.0f} > {tds_max:.0f} ppm)")

    if water_temp is not None and water_temp > water_temp_max:
        score -= min(30.0, (water_temp - water_temp_max) * 6.0)
        reasons.append(f"High water temp ({water_temp:.1f}°C > {water_temp_max}°C)")

    score = round(max(0.0, min(100.0, score)), 1)
    if score >= 80.0:
        status = "optimal"
    elif score >= 50.0:
        status = "warning"
    else:
        status = "critical"

    return HealthAssessment(health_score=score, status=status, stress_reasons=reasons)
