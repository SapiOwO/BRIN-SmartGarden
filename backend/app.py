"""SmartGarden BRIN — FastAPI Backend & WebSocket Telemetry Server."""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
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
    fetch_latest_telemetry,
    fetch_telemetry_history,
    insert_actuator_log,
    insert_telemetry,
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
    version="0.2.0",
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
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "smartgarden-brin-backend"}


@app.get("/api/system/check-update")
def check_system_update() -> dict[str, Any]:
    """Query GitHub releases/tags for SapiOwO/BRIN-SmartGarden."""
    repo = "SapiOwO/BRIN-SmartGarden"
    current_version = app.version
    try:
        with httpx.Client(timeout=4.0) as client:
            rel = client.get(f"https://api.github.com/repos/{repo}/releases/latest")
            if rel.status_code == 200:
                tag = rel.json().get("tag_name", current_version)
                return {
                    "current_version": current_version,
                    "latest_version": tag,
                    "update_available": tag.lstrip("v") != current_version,
                    "source": "releases",
                }
            tags = client.get(f"https://api.github.com/repos/{repo}/tags")
            if tags.status_code == 200 and tags.json():
                tag = tags.json()[0].get("name", current_version)
                return {
                    "current_version": current_version,
                    "latest_version": tag,
                    "update_available": tag.lstrip("v") != current_version,
                    "source": "tags",
                }
    except Exception:
        pass
    return {
        "current_version": current_version,
        "latest_version": current_version,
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
    bucket: str = "5 minutes",
    limit: int = 100,
) -> list[dict[str, Any]]:
    return fetch_telemetry_history(device_id=device_id, bucket_interval=bucket, limit=limit)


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
