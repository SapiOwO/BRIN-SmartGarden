---
title: "Case Studies: Hardware Fault Isolation & Architectural Migration"
date: 2026-12-01
tags:
  - case-studies
  - timescaledb
  - esp32
  - blender
  - react-three-fiber
---

# Case Studies

## Document Index & Changelog Timeline

| Case | Focus Area | Date | Summary |
|---|---|---|---|
| **CS-01** | DHT22 to DHT11 Replacement | 2026-11-27 | Eliminated `+51.2°C` bit-shift spikes and `DHTesp` timeouts |
| **CS-02** | DS18B20 1-Wire Pull-Up | 2026-11-27 | Diagnosed `OL` continuity and enforced `4.0 kΩ` pull-up to `3.3V` |
| **CS-03** | InfluxDB to TimescaleDB + pgvector | 2026-12-01 | Replaced Flux queries with PostgreSQL 16 hypertables & HNSW vectors |
| **CS-04** | Blender 5.3 Geometry Nodes `.glb` Export | 2026-12-01 | Resolved 172 B empty `.glb` by enabling `Apply Modifiers` on export |
| **CS-05** | Local-First PG18 + R3F Memory/Compression | 2026-12-01 | Auto-fallback `time_bucket` → `date_trunc`, Draco/Meshopt + VRAM `.dispose()` |
| **CS-06** | All-In-One Release & GHCR Alignment | 2026-12-01 | Added root `Dockerfile`, `/api/system/check-update`, and GHCR `v*.*.*` workflow |

---

## CS-01: DHT22 to DHT11 Replacement
### 1. What
Factory-defective white `DHT22 (V102)` module exhibited `+51.2°C` bit-shift spikes (`24°C` → `75°C`) and `DHTesp` timeout errors.
### 2. Who
Edge hardware & firmware team (`ESP32 DevKitC V4`).
### 3. Where
`GPIO 5` ambient temperature & humidity sensor bus.
### 4. When
2026-11-27 during bench telemetry stabilization.
### 5. Why
Bit-shift corruption on the defective DHT22 corrupted closed-loop environmental baselines.
### 6. How
Substituted the blue `DHT11` PCB module with `Adafruit DHT.h` (`#define DHTTYPE DHT11`), stabilizing readings at `25.0°C`.

---

## CS-02: DS18B20 1-Wire Pull-Up
### 1. What
Waterproof `DS18B20` probe read `DEVICE_DISCONNECTED_C` (`n/a`) on `GPIO 4`.
### 2. Who
Hardware assembly team.
### 3. Where
`GPIO 4` 1-Wire data line.
### 4. When
2026-11-27.
### 5. Why
1-Wire open-drain bus requires an external pull-up resistor to `3.3V` for reliable rise times.
### 6. How
Enforced a `4.0 kΩ` pull-up resistor between `GPIO 4` and `3.3V` with a safe `25.0°C` fallback in `AMCS-DigitalTwin.ino`.

---

## CS-03: InfluxDB to TimescaleDB + pgvector
### 1. What
Migrated Tier 3 time-series storage from InfluxDB 2 (Flux) to PostgreSQL + TimescaleDB + `pgvector`.
### 2. Who
Backend & BRIN research supervisors.
### 3. Where
`db/init.sql` and `backend/services/timescaledb_service.py`.
### 4. When
2026-12-01.
### 5. Why
Standard SQL compatibility, relational joins between sensor telemetry and plant presets, and built-in `pgvector` support.
### 6. How
Defined `sensor_telemetry` and `actuator_logs` as TimescaleDB hypertables and replaced `influxdb_service.py` with `timescaledb_service.py`.

---

## CS-04: Blender 5.3 Geometry Nodes `.glb` Export
### 1. What
Exporting a Geometry Nodes tree from Blender 5.3 produced a `172 B` empty `.glb` file.
### 2. Who
3D Digital Twin asset pipeline.
### 3. Where
Blender 5.3 glTF 2.0 exporter.
### 4. When
2026-12-01.
### 5. Why
Geometry Nodes instances are not realized into mesh data unless `Apply Modifiers` is enabled during export.
### 6. How
Enabled **Data → Mesh → Apply Modifiers** in the glTF 2.0 export panel.

---

## CS-05: Local-First PG18 + R3F Memory/Compression
### 1. What
Enabled native local PostgreSQL 18 development without requiring Docker, and hardened R3F `.glb` memory management.
### 2. Who
Full-stack & 3D frontend team.
### 3. Where
`db/init.sql`, `timescaledb_service.py`, `main.py`, and `src/components/SceneViewer.tsx`.
### 4. When
2026-12-01.
### 5. Why
Local Windows PostgreSQL 18 has `pgvector 0.8.7` without `timescaledb`, and repeated `.glb` swaps can leak GPU VRAM.
### 6. How
Wrapped `create_hypertable` in `DO $$ ... EXCEPTION $$`, auto-detected `timescaledb` in `pg_extension` with `date_trunc` fallback, and added Draco/Meshopt + `disposeObject3D()` in `SceneViewer.tsx`.

---

## CS-06: All-In-One Release & GHCR Alignment
### 1. What
Added single-container `Dockerfile`, `/api/system/check-update`, and automated GHCR publishing.
### 2. Who
Release & DevOps pipeline.
### 3. Where
`Dockerfile`, `backend/app.py`, and `.github/workflows/docker-publish.yml`.
### 4. When
2026-12-01.
### 5. Why
Matches `SapiOwO/FashionFlowAI` zero-install deployment standards for BRIN researchers.
### 6. How
Packaged Next.js + FastAPI in `Dockerfile`, added GitHub `/releases/latest` + `/tags` check in `backend/app.py`, and configured `.github/workflows/docker-publish.yml` on `v*.*.*` tags.
