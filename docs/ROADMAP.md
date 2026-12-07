---
title: "Project Roadmap"
date: 2026-12-02
tags:
  - roadmap
  - milestones
---

# Roadmap

## Completed Phases
- [x] **Phase 1 — Full-Screen 3D Viewer:** Next.js 16 + React Three Fiber + Three.js, studio lighting, Dark/Light toggle, `.glb` drag-and-drop, and two-way synced zoom slider.
- [x] **Phase 2 — Tier 3 Migration:** `docker-compose.yml` (`timescale/timescaledb-ha:pg16` + `mosquitto`), `db/init.sql`, FastAPI backend, MQTT/Serial bridges, and `pytest` suite.
- [x] **Phase 3 — Tier 4 Digital Twin HUD:** Telemetry overlay, 4-stage botanical scaling, leaf health tinting, and Web Serial / WebSocket ingestion.
- [x] **Phase 4 — Local-First Workflow:** `main.py` launcher, native PostgreSQL 18 + `pgvector` defaults, graceful TimescaleDB fallback, raw JSONL logging.
- [x] **Phase 5 — Release Pipeline:** All-In-One `Dockerfile`, `/api/system/check-update`, GHCR workflow on `v*.*.*` tags, GitHub repository `SapiOwO/BRIN-SmartGarden`.
- [x] **Phase 6 — Firmware / Host Protocol Unification:** Bidirectional newline-delimited JSON (`PUMP`, `STOP_ALL`, `CALIBRATE`, acks), shared relay engine for keypad and Web HUD, 30 s pump ceiling.
- [x] **Phase 7 — Edge Hardening & Offline RTC:** `ZS-042 DS3231` (`0x68`), non-blocking `WiFi.h` + `PubSubClient` MQTT with LWT, `esp_task_wdt` (10 s), I2C bus recovery, and 5-sample median + EMA ($\alpha = 0.25$) filtering.
- [x] **Phase 8 — Live Telemetry & Simulation Isolation (`dev`):** Removed hardcoded mock defaults in `src/app/page.tsx`, hydrated from `GET /api/telemetry/latest`, isolated demo sliders behind `Simulation Mode`, and synced `Pump 1–3` badges with live relay feedback.

## Upcoming Milestones
- **2026-12-09 / 2026-12-10:** On-site BRIN/campus prototype demonstration, two-point wet buffer calibration (`pH 6.86 / 4.01` & `TDS`), and energized pump load test.
- **2026-12-14:** Production-ready All-In-One Docker container (`brin-smartgarden:v0.2.0`).
- **2026-12-17:** Thesis review session with BRIN supervisors, permanent acrylic enclosure fabrication, and 4× Blender 5.3 `.glb` botanical assets.

## Remaining Work
### Hardware
- [ ] Flash `firmware/AMCS-DigitalTwin.ino` and run the first hardware-in-the-loop test (Web Serial → HUD → relay click, no pumps connected).
- [ ] Solder `DS18B20` header and `4.0 kΩ` pull-up, then verify `water_temp` is no longer `null`.
- [ ] Move relay outputs from `USB Bench Mode (12V Rail Isolated)` to the live 12 V pump rail.
- [ ] Optional `A2` turbidity sensor and 2-point pH recalibration against fresh buffers.
- [ ] Optional ESP32 Wi-Fi + `PubSubClient` MQTT transport (`MQTT_ENABLED=true`).

### Blender / 3D
- [ ] Export 4 discrete botanical growth-stage `.glb` assets from Blender 5.3 (`Apply Modifiers`, Draco/Meshopt).
- [ ] Swap stage models from telemetry and add KTX2 textures.

### Data / AI
- [ ] Verify native TimescaleDB hypertables on local PostgreSQL 18 (service must be running).
- [ ] Populate `agronomy_embeddings` (`pgvector`) for anomaly similarity search and RAG.
- [ ] Persist `actuator_logs` from `/api/actuators/*` and surface history charts in the HUD.

### Release
- [ ] Tag `v0.2.0` and confirm the GHCR image publishes and `docker run` starts end to end.
