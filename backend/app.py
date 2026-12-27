"""SmartGarden BRIN — FastAPI Backend & WebSocket Telemetry Server."""
from __future__ import annotations

import asyncio
import os
import subprocess
from contextlib import asynccontextmanager
from typing import Any, Literal

import csv
import io
import httpx
from fastapi.responses import StreamingResponse
from fastapi import FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from backend.services.analysis_engine import evaluate_hydroponic_health
from backend.services.battery_ai import assess_battery_health
from backend.services.bmkg_service import fetch_bmkg_forecast
from backend.services.mqtt_bridge import MqttBridge
from backend.services.raw_logger import log_raw_event
from backend.services.scheduler import run_periodic_risk_check
from backend.services.serial_bridge import SerialBridge
from backend.services.yolo_service import analyze_plant_image
from backend.services.timescaledb_service import (
    TelemetryPayload,
    delete_device,
    fetch_latest_telemetry,
    fetch_telemetry_history,
    insert_actuator_log,
    insert_telemetry,
    list_devices,
    stop_all_firmware_command,
    to_firmware_command,
    validate_pump_command,
)


class ConnectionManager:
    """Manages active WebSocket clients for live telemetry streaming."""

    def __init__(self) -> None:
        self.active: list[WebSocket] = []

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self.active.append(ws)

    def disconnect(self, ws: WebSocket) -> None:
        if ws in self.active:
            self.active.remove(ws)

    async def broadcast(self, message: dict[str, Any]) -> None:
        for ws in list(self.active):
            try:
                await ws.send_json(message)
            except Exception:
                self.disconnect(ws)


ws_manager = ConnectionManager()
latest_cache: dict[str, Any] = {}
main_loop: asyncio.AbstractEventLoop | None = None


def _on_live_telemetry(payload: TelemetryPayload) -> None:
    data = payload.model_dump()
    assessment = evaluate_hydroponic_health(
        payload.water_ph, payload.water_tds, payload.water_temp
    )
    data["health_score"] = assessment.health_score
    data["health_status"] = assessment.status
    data["stress_reasons"] = assessment.stress_reasons
    latest_cache[payload.device_id] = data
    log_raw_event("telemetry", data)
    if main_loop is not None and main_loop.is_running():
        asyncio.run_coroutine_threadsafe(ws_manager.broadcast(data), main_loop)


mqtt_bridge = MqttBridge(on_telemetry=_on_live_telemetry)
serial_bridge = SerialBridge(on_telemetry=_on_live_telemetry)


@asynccontextmanager
async def lifespan(app: FastAPI):
    global main_loop
    main_loop = asyncio.get_running_loop()
    mqtt_bridge.start()
    serial_bridge.start()
    yield
    mqtt_bridge.stop()
    serial_bridge.stop()


app = FastAPI(
    title="SmartGarden BRIN AMCS Backend",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


class PumpOverrideRequest(BaseModel):
    device_id: str = "ESP32-AMCS-01"
    target: str
    duration: int


@app.get("/health")
def health_check() -> dict[str, Any]:
    db_connected = False
    db_version: str | None = None
    try:
        import psycopg
        from backend.config import DATABASE_URL

        with psycopg.connect(DATABASE_URL, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT version();")
                row = cur.fetchone()
                if row and row[0]:
                    parts = str(row[0]).split()
                    if len(parts) >= 2:
                        major = parts[1].split(".")[0]
                        db_version = f"{parts[0]} {major}"
                    else:
                        db_version = str(row[0])[:24]
                db_connected = True
    except Exception:
        db_connected = False
        db_version = None
    return {
        "status": "ok",
        "service": "smartgarden-brin-backend",
        "db_connected": db_connected,
        "db_version": db_version,
    }


def parse_ver_tuple(ver: str) -> tuple[int, ...]:
    """Parse a semantic version string (e.g. 'v0.1.0' or '0.2.0-dev') into a comparable tuple."""
    cleaned = ver.strip().lstrip("vV").split("-")[0]
    parts: list[int] = []
    for p in cleaned.split("."):
        digits = "".join(ch for ch in p if ch.isdigit())
        if digits:
            parts.append(int(digits))
    return tuple(parts) if parts else (0,)


def _resolve_local_sha() -> str:
    env_sha = os.getenv("GIT_SHA", "").strip()
    if env_sha and env_sha.lower() != "local":
        return env_sha[:7].lower()
    return "local"


@app.get("/api/system/check-update")
def check_system_update(
    channel: Literal["stable", "dev"] | None = Query(default=None),
) -> dict[str, Any]:
    """Query GitHub releases/tags (stable) or dev branch commits (dev) for SapiOwO/BRIN-SmartGarden."""
    repo = "SapiOwO/BRIN-SmartGarden"
    active_channel = channel or os.getenv("APP_CHANNEL", "stable")
    if active_channel not in {"stable", "dev"}:
        active_channel = "stable"
    current_version = app.version
    current_channel = os.getenv("APP_CHANNEL", "stable")
    if current_channel not in {"stable", "dev"}:
        current_channel = "stable"
    current_sha = _resolve_local_sha()

    if active_channel == "dev":
        try:
            with httpx.Client(timeout=4.0) as client:
                resp = client.get(f"https://api.github.com/repos/{repo}/commits/dev")
                if resp.status_code == 200:
                    data = resp.json()
                    latest_sha = (str(data.get("sha", ""))[:7] or current_sha).lower()
                    commit_obj = data.get("commit", {})
                    commit_date = commit_obj.get("committer", {}).get("date")
                    commit_message = str(commit_obj.get("message", "")).splitlines()[0] if commit_obj.get("message") else ""
                    return {
                        "channel": "dev", "current_channel": current_channel,
                        "current_version": current_version,
                        "current_sha": current_sha,
                        "latest_sha": latest_sha,
                        "commit_date": commit_date,
                        "commit_message": commit_message,
                        "update_available": current_sha != "local" and current_sha != latest_sha,
                        "source": "dev_branch",
                    }
        except Exception:
            pass
        return {
            "channel": "dev", "current_channel": current_channel,
            "current_version": current_version,
            "current_sha": current_sha,
            "latest_sha": current_sha,
            "commit_date": None,
            "commit_message": "",
            "update_available": False,
            "source": "offline",
        }

    try:
        with httpx.Client(timeout=4.0) as client:
            rel = client.get(f"https://api.github.com/repos/{repo}/releases/latest")
            if rel.status_code == 200:
                rel_json = rel.json()
                tag = rel_json.get("tag_name", current_version)
                return {
                    "channel": "stable", "current_channel": current_channel,
                    "current_version": current_version,
                    "latest_version": tag,
                    "published_at": rel_json.get("published_at"),
                    "release_notes": rel_json.get("body", ""),
                    "update_available": parse_ver_tuple(tag) > parse_ver_tuple(current_version),
                    "source": "releases",
                }
            tags = client.get(f"https://api.github.com/repos/{repo}/tags")
            if tags.status_code == 200 and tags.json():
                tag = tags.json()[0].get("name", current_version)
                return {
                    "channel": "stable", "current_channel": current_channel,
                    "current_version": current_version,
                    "latest_version": tag,
                    "published_at": None,
                    "update_available": parse_ver_tuple(tag) > parse_ver_tuple(current_version),
                    "source": "tags",
                }
    except Exception:
        pass
    return {
        "channel": "stable", "current_channel": current_channel,
        "current_version": current_version,
        "latest_version": current_version,
        "published_at": None,
        "update_available": False,
        "source": "offline",
    }


@app.get("/api/telemetry/latest")
def get_latest(device_id: str = "ESP32-AMCS-01") -> dict[str, Any]:
    if device_id in latest_cache:
        return latest_cache[device_id]
    row = fetch_latest_telemetry(device_id)
    if row is not None:
        return row
    return {"device_id": device_id, "status": "no_data"}


@app.get("/api/telemetry/history")
def get_history(
    device_id: str = "ESP32-AMCS-01",
    bucket: str = "5m",
    limit: int = 100,
    start_date: str | None = None,
    end_date: str | None = None,
) -> list[dict[str, Any]]:
    return fetch_telemetry_history(
        device_id=device_id,
        bucket_interval=bucket,
        limit=limit,
        start_date=start_date,
        end_date=end_date,
    )


@app.get("/api/telemetry/export.csv")
def export_telemetry_csv(
    device_id: str = "ESP32-AMCS-01",
    bucket: str = "raw",
    limit: int = 500,
    start_date: str | None = None,
    end_date: str | None = None,
) -> StreamingResponse:
    """Export historical telemetry rows as a downloadable CSV for researchers."""
    rows = fetch_telemetry_history(
        device_id=device_id,
        bucket_interval=bucket,
        limit=limit,
        start_date=start_date,
        end_date=end_date,
    )
    buf = io.StringIO()
    fieldnames = [
        "bucket",
        "device_id",
        "air_temp",
        "air_hum",
        "light_pct",
        "water_ph",
        "water_tds",
        "water_temp",
        "pump_1",
        "pump_2",
        "pump_3",
    ]
    writer = csv.DictWriter(buf, fieldnames=fieldnames, extrasaction="ignore")
    writer.writeheader()
    for row in rows:
        cleaned = {
            k: round(v, 3) if isinstance(v, float) else v
            for k, v in row.items()
        }
        writer.writerow(cleaned)
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{device_id}_{bucket}_telemetry.csv"'},
    )


@app.get("/api/devices")
def get_devices() -> list[dict[str, Any]]:
    devices = list_devices()
    by_id = {d["device_id"]: d for d in devices}
    for dev_id, cached in latest_cache.items():
        if dev_id in by_id:
            if isinstance(cached, dict) and "modules" in cached:
                by_id[dev_id]["modules"] = cached["modules"]
        else:
            by_id[dev_id] = {
                "device_id": dev_id,
                "last_seen": cached.get("ts") if isinstance(cached, dict) else None,
                "age_seconds": 0.0,
                "online": True,
                "modules": cached.get("modules") if isinstance(cached, dict) else None,
            }
    return list(by_id.values())


@app.delete("/api/devices/{device_id}")
def remove_device(device_id: str) -> dict[str, Any]:
    deleted = delete_device(device_id)
    latest_cache.pop(device_id, None)
    return {"status": "deleted", "device_id": device_id, "deleted_rows": deleted}


@app.post("/api/telemetry/ingest")
def ingest_telemetry(payload: TelemetryPayload) -> dict[str, Any]:
    insert_telemetry(payload)
    _on_live_telemetry(payload)
    return {"status": "accepted", "device_id": payload.device_id}


@app.post("/api/command/pump")
@app.post("/api/actuators/pump")
def send_pump_command(req: PumpOverrideRequest) -> dict[str, Any]:
    try:
        cmd = validate_pump_command(req.target, req.duration)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    fw_cmd = to_firmware_command(cmd)
    log_raw_event("actuator_command", {"device_id": req.device_id, **fw_cmd})
    insert_actuator_log(req.device_id, req.target, "PUMP", req.duration, source="api")
    sent_mqtt = mqtt_bridge.publish_command(req.device_id, fw_cmd)
    sent_serial = serial_bridge.send_command(fw_cmd)
    return {
        "status": "dispatched",
        "command": fw_cmd,
        "transports": {"mqtt": sent_mqtt, "serial": sent_serial},
    }


@app.post("/api/actuators/stop-all")
def stop_all_pumps(device_id: str = "ESP32-AMCS-01") -> dict[str, Any]:
    fw_cmd = stop_all_firmware_command()
    log_raw_event("actuator_command", {"device_id": device_id, **fw_cmd})
    insert_actuator_log(device_id, "all", "STOP_ALL", 0, source="api")
    sent_mqtt = mqtt_bridge.publish_command(device_id, fw_cmd)
    sent_serial = serial_bridge.send_command(fw_cmd)
    return {
        "status": "dispatched",
        "command": fw_cmd,
        "transports": {"mqtt": sent_mqtt, "serial": sent_serial},
    }


@app.get("/api/ai/battery")
def get_battery_risk(
    battery_percentage: float = 80.0,
    pv_power: float = 45.0,
    load_power: float = 15.0,
) -> dict[str, Any]:
    res = assess_battery_health(battery_percentage, pv_power, load_power)
    return {
        "battery_percentage": res.battery_percentage,
        "net_power_w": res.net_power_w,
        "risk_level": res.risk_level,
        "recommendation": res.recommendation,
    }


@app.get("/api/ai/weather")
def get_weather(adm4: str = "32.71.01.1001") -> dict[str, Any]:
    return fetch_bmkg_forecast(adm4_code=adm4)


@app.post("/api/ai/scan")
def run_plant_scan(image_path: str | None = None) -> dict[str, Any]:
    return analyze_plant_image(image_path=image_path)


@app.get("/api/ai/risk")
def get_risk_check(device_id: str = "ESP32-AMCS-01") -> dict[str, Any]:
    return run_periodic_risk_check(device_id=device_id)


@app.websocket("/ws/telemetry")
async def websocket_telemetry(ws: WebSocket) -> None:
    await ws_manager.connect(ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(ws)
