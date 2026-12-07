---
title: "Quickstart Guide"
date: 2026-12-01
tags:
  - quickstart
  - docker
  - fastapi
  - nextjs
---

# Quickstart Guide

## 1. Local-First Development (Single Terminal)
```bash
python main.py
```
- Launches **FastAPI** (`:8000`) + **Next.js** (`:3000`) concurrently with color-coded `[BACKEND]` / `[FRONTEND]` logs in `logs/runtime.log` and raw JSONL telemetry in `logs/raw_telemetry.jsonl`.
- Optional flags: `--backend-only`, `--frontend-only`, `--docker`.

## 2. Docker Production Shipping
```bash
docker compose up -d --build
```
- **TimescaleDB + pgvector:** `localhost:5433` (`smartgarden_twin`)
- **Mosquitto MQTT:** `localhost:1883` (TCP) & `localhost:9001` (WebSockets)
- **FastAPI Backend:** `localhost:8000`
- **Next.js 3D Frontend:** `localhost:3000`
- **Update Channels:** Use the top-right version pill to switch between **Stable** (GitHub Releases `v*.*.*` → `:latest`) and **Dev** (`dev` branch commits → `:dev`).
- **Running `:dev` alongside `:latest`:** Map `:dev` to alternate host ports (e.g. `-p 3001:3000 -p 8001:8000`) so both containers can run simultaneously without port conflicts.

## 4. Verification
```bash
npm run lint && npm run build
pytest backend/tests
```

## 3. Flash the ESP32 Firmware & Test the Serial Link
1. Open `firmware/AMCS-DigitalTwin.ino` in the Arduino IDE (board: `ESP32 Dev Module`) and install the libraries listed in `docs/TOOLS.md`.
2. Upload at `115200 bps`. The TFT boots into `A:Env`; keypad `A`–`D` switch pages, `*` rotates the screen (saved to NVS), and on `C:Pmp` keys `1`–`3` toggle pumps and `0` stops all.
3. Close the Arduino Serial Monitor (the COM port is exclusive), then either:
   - **Browser:** open the HUD (`Activity` icon → `Serial`) and pick the ESP32 port (Chromium-based browsers only), or
   - **Backend:** set `SERIAL_PORT=COM3` in `.env` and run `python main.py`.
4. Verify the link: telemetry frames appear every 1.5 s, and a HUD pump pulse prints an `{"ack":"PUMP",...}` line and updates `C:Pmp` on the TFT. The firmware caps every pulse at 30 s.
5. Raw frames, acks, and commands are recorded in `logs/raw_telemetry.jsonl` for audit.
