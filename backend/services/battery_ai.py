"""Solar & battery energy risk assessment service (ported from AIServer)."""
from __future__ import annotations

from dataclasses import dataclass


@dataclass
class BatteryAssessment:
    """Battery & solar power autonomy assessment."""

    battery_percentage: float
    net_power_w: float
    risk_level: str  # "low" | "moderate" | "high"
    recommendation: str


def assess_battery_health(
    battery_percentage: float,
    pv_power: float = 0.0,
    load_power: float = 0.0,
) -> BatteryAssessment:
    """Evaluate solar/battery autonomy and return a risk level."""
    net_power = round(pv_power - load_power, 2)
    if battery_percentage >= 60.0:
        risk = "low"
        rec = "Nominal solar/battery reserve."
    elif battery_percentage >= 30.0:
        risk = "moderate"
        rec = "Conserve non-essential pump cycles if cloud cover persists."
    else:
        risk = "high"
        rec = "Low battery reserve; defer high-draw actuation."

    return BatteryAssessment(
        battery_percentage=round(battery_percentage, 1),
        net_power_w=net_power,
        risk_level=risk,
        recommendation=rec,
    )
