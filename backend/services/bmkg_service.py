"""BMKG weather forecast client (ported from AIServer)."""
from __future__ import annotations

import logging
from typing import Any

import httpx

logger = logging.getLogger(__name__)

BMKG_API_URL = "https://api.bmkg.go.id/publik/prakiraan-cuaca"


def fetch_bmkg_forecast(adm4_code: str = "32.71.01.1001") -> dict[str, Any]:
    """Fetch local weather forecast from BMKG public API with graceful fallback."""
    try:
        with httpx.Client(timeout=5.0) as client:
            resp = client.get(BMKG_API_URL, params={"adm4": adm4_code})
            resp.raise_for_status()
            return {"status": "ok", "adm4": adm4_code, "data": resp.json()}
    except Exception as exc:
        logger.warning("BMKG API unavailable (%s); returning fallback.", exc)
        return {
            "status": "fallback",
            "adm4": adm4_code,
            "data": {"weather_desc": "Unavailable", "temp_c": None},
        }
