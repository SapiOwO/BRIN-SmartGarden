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
|  Docker Ship: PG 18 + TimescaleDB 2.32.2 + pgvector (time_bucket) |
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
| `ADS1115` | `I2C 0x48` (`SDA=21, SCL=22`) | 5-sample median + EMA (`α = 0.25`) (`A0=pH`, `A1=TDS`, `A2=Turbidity?` `NULL`-safe; `TS-300B` excluded due to missing external `G-A-D-V` conditioning PCB) |
| `ZS-042 DS3231 RTC` | `I2C 0x68` (`SDA=21, SCL=22`) | CR2032 battery backup for offline ISO-8601 timestamping |
| `Relays (Active-LOW)` | `GPIO 25, 26, 27, 14` | `pump_1..4` (`HIGH` before `OUTPUT`); jumpers `S1–S4` set to `L`. `COM1–COM3` bridged to external battery `+`, `NO1–NO3` wired to Kamoer pump `+` leads, `NC1–NC3` & Ch 4 empty, all pump `-` leads tied directly to external battery `-` |
| `ST7735S TFT` | `VSPI` (`15, 16, 17, 23, 18`) | `160×128` NVS-persisted rotation |

## 4. Edge Case Mitigation Matrix

| Edge Case | Mitigation |
|---|---|
| Missing `A2` Turbidity sensor | `turbidity` & `raw_turb_v` are `DOUBLE PRECISION NULL` in DB and `float \| None` in Pydantic |
| TimescaleDB absent locally | `db/init.sql` wraps `create_hypertable` in `DO $$ ... EXCEPTION WHEN OTHERS $$`; `timescaledb_service.py` falls back to `date_trunc` |
| Runaway pump command | `validate_pump_command()` enforces `0 <= duration <= 30,000 ms` (matches firmware `MAX_PUMP_MS`); `0` = immediate stop of that channel, `STOP_ALL` stops every relay |
| Non-JSON serial noise / ack frames | `parse_serial_line()` classifies each line as `telemetry`, `ack`, or `ignore`; boot noise and partial JSON never reach the database |
| Missing DHT11 / DS18B20 reading | Firmware emits JSON `null` (never `NaN`); `normalize_firmware_telemetry()` keeps `None`, and the HUD keeps the previous value |

## 5. Serial / MQTT Wire Protocol (Firmware ⇄ Host)

All traffic is newline-delimited RFC 8259 JSON at `115200 bps`. The same frames are used by the browser (Web Serial API), the FastAPI `serial_bridge`, and the MQTT topics (`brin/water/{device_id}/up/telemetry`, `.../down/cmd`).

**Telemetry (ESP32 → host, every 1500 ms):**
```json
{"device_id":"ESP32-AMCS-01","ts":"2026-12-03T15:30:00","temp":25.0,"hum":37.0,"light":71.0,"water_temp":22.6,"ph":6.86,"tds":120.0,"raw_ph_v":1.500,"raw_tds_v":0.150,"relays":[0,0,0,0]}
```

**Commands (host → ESP32):**
```json
{"cmd":"PUMP","channel":1,"duration_ms":3000}
{"cmd":"PUMP","channel":2,"duration_ms":0}
{"cmd":"STOP_ALL"}
```

**Acknowledgements (ESP32 → host):** `{"ack":"PUMP","channel":1,"state":1}` and `{"ack":"STOP_ALL","relays":[0,0,0,0]}`.

| Firmware key | Database column (`sensor_telemetry`) | Transformation |
|---|---|---|
| `temp` / `hum` | `air_temp` / `air_hum` | none |
| `light` | `light_pct` | rounded to integer |
| `ph` / `tds` | `water_ph` / `water_tds` | none |
| `water_temp` | `water_temp` | none |
| `raw_ph_v` | `raw_ph_mv` | volts × 1000 |
| `raw_tds_v` | `raw_tds_v` | none |
| `relays[0..3]` | `pump_1..pump_4` | `0/1` |

Channels map `1 → pump_1 (pH+)`, `2 → pump_2 (pH-)`, `3 → pump_3 (Nutrient)`, `4 → pump_4 (auxiliary, not shown on the TFT)`. Local keypad actions (`C:Pmp` keys `1`–`3`, `0` = stop) and remote commands share one relay engine with `millis()` auto-shutoff, so the TFT and the Web HUD always reflect the same `pumpState[]`.

## 6. Web 3D Views & On-the-Fly Provisioning
- **52px Minimalist Sidebar (`src/app/page.tsx`):** Switches between **3D Digital Twin** (live Web Serial / WebSocket HUD + `DB Logging: ON/PAUSED`), **Historical Telemetry & Logs** (`raw`/`1m`/`5m`/`1h`/`1d` + `GET /api/telemetry/export.csv`), and **Hardware & Server Setup** (`SET_NET` USB Serial provisioning into ESP32 NVS `"net"` namespace).
| VRAM leak on `.glb` swap | `LoadedGltfModel` revokes `ObjectURL`s and calls `.dispose()` on geometries, materials, and textures |
