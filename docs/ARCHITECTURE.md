---
title: "System Architecture: SmartGarden AMCS & Digital Twin"
date: 2026-12-01
tags:
  - architecture
  - esp32
  - timescaledb
  - pgvector
  - react-three-fiber
---

# Architecture Overview

## 1. End-to-End Data Flow

```mermaid
flowchart LR
    ESP32["ESP32 DevKitC V4\n(DHT11, LDR, DS18B20, ADS1115)"] -->|"USB Serial 115200\nor MQTT TCP 1883"| Bridge["FastAPI Backend (:8000)\nserial_bridge / mqtt_bridge"]
    Bridge -->|"SQL INSERT"| DB["PostgreSQL 18 / TimescaleDB\n+ pgvector (HNSW)"]
    Bridge -->|"WebSocket /ws/telemetry"| R3F["Next.js 16 + R3F (:3000)\n3D Digital Twin"]
    ESP32 -->|"Web Serial API"| R3F
    R3F -->|"POST /api/actuators/pump"| Bridge
```

## 2. Tier 1–4 System Boundaries

```text
+-------------------------------------------------------------------+
| Tier 1 & 2: Edge Hardware (ESP32 DevKitC V4)                      |
|  DHT11 (GPIO 5) | LDR (GPIO 34) | DS18B20 (GPIO 4, 4.0k pull-up)  |
|  ADS1115 (0x48, SDA=21, SCL=22): A0=pH, A1=TDS, A2=Turbidity(opt) |
|  4-Ch Active-LOW Relay: IN1=25, IN2=26, IN3=27, IN4=14            |
+-------------------------------+-----------------------------------+
                                | Dual-Transport JSON (Serial 115200 / MQTT)
                                v
+-------------------------------------------------------------------+
| Tier 3: Backend & Dual-Mode Metastore                             |
|  FastAPI (:8000) + raw_logger (logs/raw_telemetry.jsonl)          |
|  Local Dev: PostgreSQL 18 + pgvector 0.8.7 (date_trunc fallback)  |
|  Docker Ship: timescale/timescaledb-ha:pg16 (time_bucket)         |
+-------------------------------+-----------------------------------+
                                | WebSocket (/ws/telemetry) or Web Serial
                                v
+-------------------------------------------------------------------+
| Tier 4: Web 3D Digital Twin (Next.js 16 + React Three Fiber)      |
|  Draco/Meshopt .glb, VRAM .dispose(), 4-stage damped plant shader |
+-------------------------------------------------------------------+
```

## 3. Verified ESP32 GPIO Pin Map

| Component | Interface / Pin | Notes |
|---|---|---|
| `DHT11` | `GPIO 5` | Air temp (°C) & humidity (%) |
| `LDR (4-pin)` | `GPIO 34` | `LDR_INVERT = true`, 0–100% |
| `DS18B20` | `GPIO 4` | 1-Wire with `4.0 kΩ` pull-up to `3.3V` |
| `ADS1115` | `I2C 0x48` (`SDA=21, SCL=22`) | 8× oversampling (`A0=pH`, `A1=TDS`, `A2=Turbidity?`) |
| `Relays (Active-LOW)` | `GPIO 25, 26, 27, 14` | `pump_1..4` (`HIGH` before `OUTPUT`) |
| `ST7735S TFT` | `VSPI` (`15, 16, 17, 23, 18`) | `160×128` NVS-persisted rotation |

## 4. Edge Case Mitigation Matrix

| Edge Case | Mitigation |
|---|---|
| Missing `A2` Turbidity sensor | `turbidity` & `raw_turb_v` are `DOUBLE PRECISION NULL` in DB and `float \| None` in Pydantic |
| TimescaleDB absent locally | `db/init.sql` wraps `create_hypertable` in `DO $$ ... EXCEPTION WHEN OTHERS $$`; `timescaledb_service.py` falls back to `date_trunc` |
| Runaway pump command | `validate_pump_command()` enforces `0 <= duration <= 7,200,000 ms` (`0` = immediate stop) |
| VRAM leak on `.glb` swap | `LoadedGltfModel` revokes `ObjectURL`s and calls `.dispose()` on geometries, materials, and textures |
