---
title: "Approved Toolchain Registry"
date: 2026-12-02
tags:
  - tools
  - toolchain
---

# Approved Toolchain Registry

| Tool | Purpose |
|---|---|
| **Next.js 16 + React Three Fiber** | Web 3D Digital Twin frontend |
| **FastAPI + Uvicorn** | Tier 3 REST & WebSocket API |
| **PostgreSQL 18 + pgvector 0.8.7 (native)** | Local-first development database (`localhost:5432`) |
| **PostgreSQL 16 + TimescaleDB + pgvector (Docker)** | Shipping database with hypertables (`time_bucket`) |
| **Eclipse Mosquitto** | Optional MQTT TCP (`1883`) & WebSocket (`9001`) broker |
| **Arduino IDE / ESP32 core** | Firmware build for `firmware/AMCS-DigitalTwin.ino` |
| **Pytest + ESLint** | Automated backend & frontend verification |

## Firmware Libraries (Arduino Library Manager)
`Adafruit GFX Library`, `Adafruit ST7735 and ST7789 Library`, `Adafruit ADS1X15`, `DHT sensor library`, `I2CKeyPad`, `OneWire`, `DallasTemperature`, and the built-in `Preferences`. The JSON parser is dependency-free by design (no `ArduinoJson`).

## Tool Check Status
| Tool | Status |
|---|---|
| `graphify` (`python -m graphify`) | Installed globally but only exposes `install` / `uninstall`; no `graphify-out/graph.json` exists, so dependency audits fall back to `git grep` call-site mapping. |
| `rtk` | Not used in this repository session. |
