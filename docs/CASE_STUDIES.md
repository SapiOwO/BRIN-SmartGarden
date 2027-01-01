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
| **CS-07** | Firmware Serial-JSON & HMI Unification | 2026-12-02 | Merged bench-verified TFT/keypad firmware with bidirectional JSON Serial; aligned backend, HUD, and 30 s pump cap |
| **CS-08** | DS3231 Offline RTC, Wi-Fi MQTT & Peripheral Audit | 2026-12-03 | Added `ZS-042 DS3231` (`0x68`), non-blocking `PubSubClient` LWT, `esp_task_wdt`, I2C recovery, and `TS-300B` `NULL`-safe exclusion |
| **CS-09** | Live Telemetry Hydration, Sim Isolation & Dual-Channel | 2026-12-07 | Removed mock defaults, isolated `Simulation Mode`, and hardened `parse_ver_tuple()` + 7-char SHA comparison |
| **CS-10** | GHCR CI/CD on SHA-256 Repo & All-In-One Dockerfile | 2026-12-07 | Replaced `actions/checkout@v4` with `git clone` for SHA-256 compatibility and guarded `pgvector` in `db/init.sql` |
| **CS-11** | Local-to-Docker PG18 + TimescaleDB + pgvector 1:1 Parity | 2026-12-07 | Pinned Node 22, Python 3.12, and PostgreSQL 18 + TimescaleDB 2.32.2 + pgvector 0.8.7 in `Dockerfile` and `docker-compose.yml` |
| **CS-12** | 52px Sidebar, Historical Explorer & NVS Wi-Fi Provisioning | 2026-12-08 | Added 52px left sidebar (3D Twin / History + CSV Export / Hardware & Server Setup) and NVS `SET_NET` provisioning |
| **CS-13** | Cozy Minimalist HUD (Gogh-Style) & EN/ID Localization | 2026-12-13 | Redesigned HUD with translucent black floating pills (`bg-black/65`), 44×44px circular left rail, bottom-left clock, bottom-center Serial/WS dock, and `EN`/`ID` toggle |
| **CS-14** | 1:1 FluffyTree Shaders (`three@0.186`), Sky Parity & HUD Cleanup | 2026-12-14 | Ported `fluffytree-threejs` grass/canopy/opaque shaders with `three@0.186` 6-arg `getShadow()`, Perlin wind, `rawHexColor`, removed Light/Dark mode, and wired `EN`/`ID` HUD copy |
| **CS-15** | MicroSD Edge Buffer (`DUMP_SD`), Module Health & Idempotent Sync | 2026-12-15 | Added `/queue.jsonl` microSD buffering (`SD_CS=13`), `DUMP_SD` replay, `D:Sys` module readiness (`ADS`/`RTC`/`SD`/`DHT`/`H2O`), idempotent `insert_telemetry()`, and `Sync SD Logs` UI |
| **CS-16** | TFT `B:H2O`/`D:Sys` Cleanup, NVS `device_id` & Connection UX | 2026-12-15 | Persisted `dev_id` in NVS `"net"` with runtime Wi-Fi/MQTT activation, moved `WaterT` to `B:H2O`, decluttered `D:Sys` (`OK`/`-`), and added Device Selector + Setup Guide |
| **CS-17** | `maintainNetwork()` MQTT Fix, `SCAN_WIFI` & `Server / DB` | 2026-12-15 | Fixed `maintainNetwork()` `wifiProvisioned` + dynamic MQTT topics, added `SCAN_WIFI` SSID scanner + Hidden Network toggle, and renamed `Wi-Fi / WS` to `Server / DB` |
| **CS-18** | ESP32 2.4 GHz WPA2 Radio Constraint & USB Wi-Fi TX Brownout Isolation | 2026-12-15 | Verified on-the-fly `SET_NET` + `SCAN_WIFI` (`SAPI-AMCS`), isolated `5 GHz`/`WPA3` AP incompatibility, and documented `LM2596` `5.0V` rail requirement for Wi-Fi TX |
| **CS-19** | Real-Time Heartbeat (`GET /api/devices`), Auto-Connect & Unified Wi-Fi Dropdown | 2026-12-16 | Added `GET /api/devices` (`online <= 20s`), `DELETE /api/devices/{id}`, auto-connect WS, `ONLINE`/`OFFLINE` badge, `OK`/`ERR` diagnostics, and unified Wi-Fi dropdown |
| **CS-20** | Isolated 3D Tree, Circular Gauges, Interactive Trend Chart & Demo Modes | 2026-12-16 | Isolated tree pivot in `SceneViewer.tsx`, added `64×64px` circular gauges, `DEMO-*` modes, `start_date`/`end_date` filtering, and full-width interactive Trend Chart |
| **CS-21** | Optional MQTTS mTLS (`:8883`) via Gitignored `secrets_tls.h` | 2026-12-21 | Added `WiFiClientSecure` mTLS + NTP sync guarded by `#if __has_include("secrets_tls.h")`, `.gitignore` protection for certs/keys, and `secrets_tls.example.h` |
| **CS-22** | Matte Studio Palette, `Debug Mode` ↔ `Production (mTLS)` & Capsule HUD | 2026-12-31 | Applied matte `#303030–#4a4a4a` studio gradient + vignette, removed low-poly fallback flash, merged top-right into 1 capsule + Gear, and scoped Setup panels to `Debug Mode (USB)` |
| **CS-23** | End-to-End MQTTS mTLS Verification & User-Oriented Setup | — | Locked `netBroker` to `MQTT_DEFAULT_BROKER`, removed `broker` from UI `SET_NET`, unified SSID input with `<datalist>`, added backend mTLS env support, and verified `WiFi:OK NTP:OK MQTT:OK rc=0` |

---

## CS-23: End-to-End MQTTS mTLS Verification & User-Oriented Setup
### 1. What
Locked `netBroker` to `MQTT_DEFAULT_BROKER` in firmware `setup()` when `MQTT_TLS_ENABLED` is enabled, removed the `Server IP / Host (MQTT Broker)` field and `"broker"` key from the UI `SET_NET` command, replaced the hidden-network dropdown toggle with a single `<input>` + `<datalist>` SSID field, and added optional mTLS listener configuration to `backend/config.py` and `backend/services/mqtt_bridge.py`.
### 2. Who
Edge Firmware, Backend & Frontend maintainers.
### 3. When
Current verification cycle.
### 4. Where
`firmware/AMCS-DigitalTwin/AMCS-DigitalTwin.ino`, `src/app/page.tsx`, `backend/config.py`, `backend/services/mqtt_bridge.py`.
### 5. Why
Stale NVS `broker` entries overrode compiled mTLS settings after `SET_NET`, hidden AP SSIDs slowed/stalled ESP32 association, a `MQTT_USER` spelling mismatch caused `rc=5 (Auth Failed)`, and the manual broker input cluttered the user-facing setup flow.
### 6. How
1. Guarded `netBroker` initialization in `setup()` with `#if defined(MQTT_TLS_ENABLED) && MQTT_TLS_ENABLED`.
2. Removed the broker field and `"broker"` payload property from `src/app/page.tsx`, simplifying Wi-Fi selection to a single case-sensitive `<input list="wifi-ssid-list">`.
3. Added optional `MQTT_USER`/`MQTT_PASS`/`MQTT_CLIENT_ID`/`MQTT_CA_CERT`/`MQTT_CLIENT_CERT`/`MQTT_CLIENT_KEY` env vars and console `[MQTT]` diagnostics in `mqtt_bridge.py`.
4. Verified `WiFi:OK NTP:OK MQTT:OK rc=0` over USB diagnostics after disabling hidden SSID broadcast on the `2.4 GHz` `WPA2-Personal` hotspot and aligning `MQTT_USER` with the certificate identity.

---

## CS-22: Matte Studio Palette, `Debug Mode` ↔ `Production (mTLS)` & Capsule HUD
### 1. What
Updated `SceneViewer.tsx` and `page.tsx` to adopt a neutral matte `#303030 → #3d3d3d → #4a4a4a` gradient + radial vignette with `#18181b/75` glass HUD surfaces, removed the `DefaultHydroponicModel` `<Suspense>` fallback flash, merged the top-right bar into a single capsule + standalone Gear button (with `Serial (USB)` shown only in Debug Mode and `Auto-Rotate` removed), replaced the plain status line with pill chips, and hid USB/Wi-Fi/Docker/relay setup panels in `Production (mTLS)`.
### 2. Who
3D Graphics & Frontend maintainers.
### 3. When
2026-12-31.
### 4. Where
`src/components/SceneViewer.tsx`, `src/app/page.tsx`.
### 5. Why
The flat sky backdrop, cluttered top-right pill bars, plain text status line, and always-visible setup panels clashed with the production workflow where the server runs Docker and USB is only for debugging/provisioning.
### 6. How
1. Enabled `alpha: true` and `<Suspense fallback={null}>` in `SceneViewer.tsx`; removed `<color>` and `<fogExp2>`.
2. Applied the matte studio gradient + radial vignette and `#18181b/75` glass HUD surfaces in `page.tsx` (leaving the clock untouched).
3. Merged the top-right controls into 1 capsule + Gear button, switched labels to `Debug Mode (USB)` ↔ `Production (mTLS)` with two-way confirmation, and hid setup panels in `Production (mTLS)` while showing real connected devices.

---

## CS-21: Optional MQTTS mTLS (`:8883`) via Gitignored `secrets_tls.h`
### 1. What
Added optional mutual-TLS (`WiFiClientSecure`, port `8883`, CA + client cert/key + broker auth) and NTP time sync to `AMCS-DigitalTwin.ino`, protected by `#if __has_include("secrets_tls.h")`, with `.gitignore` rules for `*.crt`, `*.key`, `*.pem`, and `firmware/**/secrets_tls.h`, plus a safe placeholder template `secrets_tls.example.h`.
### 2. Who
Edge Firmware & Security maintainers.
### 3. When
2026-12-21.
### 4. Where
`.gitignore`, `firmware/AMCS-DigitalTwin/secrets_tls.example.h`, `firmware/AMCS-DigitalTwin/AMCS-DigitalTwin.ino`.
### 5. Why
Production EMQX telemetry requires encrypted mTLS transport on port `8883` with valid NTP system time for certificate date verification, without leaking certificates, private keys, or credentials to Git.
### 6. How
1. Ignored `*.crt`, `*.key`, `*.pem`, and `firmware/**/secrets_tls.h` in `.gitignore` and committed only `secrets_tls.example.h`.
2. Guarded `WiFiClientSecure`, `setCACert`/`setCertificate`/`setPrivateKey`, and `MQTT_USER`/`MQTT_PASS` behind `#if __has_include("secrets_tls.h")`, falling back cleanly to plain `WiFiClient` `:1883` when absent.
3. Added `configTime(7 * 3600, 0, "pool.ntp.org", "time.nist.gov")` upon Wi-Fi connect so TLS validity checks succeed.

---

## CS-20: Isolated 3D Tree, Circular Gauges, Interactive Trend Chart & Demo Modes
### 1. What
Isolated the 3D tree pivot in `SceneViewer.tsx` (hiding `landscape`/`grass`, removing `<Center>`), upgraded the Telemetry HUD to `w-[430px]` with `64×64px` SVG circular gauges + `DEMO-HEALTHY`/`DEMO-STRESSED`/`DEMO-CRITICAL` modes, added `start_date`/`end_date` filtering in `backend/`, and built a full-width `h-[380px]` interactive Trend Chart (click-to-isolate columns, wheel zoom, 24 h axis, crosshair tooltip) alongside unified full-screen `History`, `Setup`, and `System Version` views.
### 2. Who
3D Graphics, Backend & Frontend maintainers.
### 3. When
2026-12-16.
### 4. Where
`src/components/SceneViewer.tsx`, `src/app/page.tsx`, `backend/app.py`, `backend/services/timescaledb_service.py`.
### 5. Why
To provide an intuitive, consistent researcher experience with immediate visual health feedback (`DEMO-*`), clear circular gauges, and interactive multi-metric time-series inspection.
### 6. How
1. Hid `landscape`/`grass` meshes and removed `<Center>` in `SceneViewer.tsx`; set `DEFAULT_ZOOM = 0.45`.
2. Added `start_date`/`end_date` SQL filtering in `timescaledb_service.py` and `app.py`.
3. Built the `64×64px` circular gauges, `DEMO-*` state generator, full-width `h-[380px]` SVG Trend Chart, and unified `w-full` full-screen views in `page.tsx`.

---

## CS-19: Real-Time Heartbeat (`GET /api/devices`), Auto-Connect & Unified Wi-Fi Dropdown
### 1. What
Added `GET /api/devices` (`last_seen`, `age_seconds`, `online <= 20s`) and `DELETE /api/devices/{device_id}` in `backend/`, and upgraded `src/app/page.tsx` with auto-connect WebSocket + 5 s `/api/devices` polling, `ONLINE`/`OFFLINE (Last seen ...)` status pill, offline device removal, `OK`/`ERR` module diagnostics, and a unified `Wi-Fi Network` `<select>` dropdown with `+ Hidden Network`.
### 2. Who
Backend & Frontend maintainers.
### 3. When
2026-12-16.
### 4. Where
`backend/services/timescaledb_service.py`, `backend/app.py`, `backend/tests/test_backend.py`, `src/app/page.tsx`.
### 5. Why
Researchers needed automatic device discovery without manual `Server / DB` toggling, accurate `ONLINE`/`OFFLINE` heartbeat status, cleanup for legacy test IDs, and a cleaner single-dropdown Wi-Fi selector.
### 6. How
1. Implemented `list_devices()` and `delete_device()` in `timescaledb_service.py` + endpoints in `app.py` + `test_devices_list_and_delete`.
2. Added auto-connect WS + 5 s `/api/devices` polling, `isOnline` badge, `Trash2` delete button, `OK`/`ERR` module badges, and unified `Wi-Fi Network` `<select>` in `page.tsx`.

---

## CS-18: ESP32 2.4 GHz WPA2 Radio Constraint & USB Wi-Fi TX Brownout Isolation
### 1. What
Verified `AMCS-DigitalTwin.ino` on the `ESP32 DevKitC V4` inside the Duradus enclosure using Web Serial `SCAN_WIFI` + `SET_NET` (`device_id`: `SAPI-AMCS`), achieving live `WiFi: <WIFI_SSID> (OK)` and module diagnostics (`ADS:OK`, `RTC:OK`, `DHT:OK`, `H2O:OK`, `Key:OK`, `WaterT: 21.1 C`) on the ST7735S TFT.
### 2. Who
Edge Hardware & Firmware maintainers.
### 3. When
2026-12-15.
### 4. Where
`firmware/AMCS-DigitalTwin/AMCS-DigitalTwin.ino`, `ESP32 DevKitC V4` + Duradus enclosure power bus.
### 5. Why
Initial Wi-Fi provisioning stalled because the target AP used `5 GHz` / `WPA3-Personal` (unsupported by ESP32's `2.4 GHz` `802.11 b/g/n` `WPA2` radio), and high-current Wi-Fi TX bursts over laptop USB power triggered brownout resets.
### 6. How
1. Switched the target AP to `2.4 GHz` `WPA2-Personal`, confirming immediate `WiFi: <WIFI_SSID> (OK)` on TFT `D:Sys`.
2. Scheduled dedicated `LM2596` (`5.0 V` logic) and `XL4015` (`11.5–12.0 V` pump) buck regulation ahead of the 2026-12-17 BRIN installation.

---

## CS-17: `maintainNetwork()` MQTT Fix, `SCAN_WIFI` & `Server / DB`
### 1. What
Fixed `maintainNetwork()` in `AMCS-DigitalTwin.ino` to honor `wifiProvisioned` and dynamic `netDeviceId`/`topicStatus`/`topicCmd`, added `SCAN_WIFI` serial Wi-Fi discovery and live `D:Sys` Wi-Fi state (`-` / `(...)` / `(OK)`), and added `Scan Wi-Fi` dropdown + `Hidden Network` toggle + `Server / DB` label in `src/app/page.tsx`.
### 2. Who
Edge Firmware & Frontend maintainers.
### 3. When
2026-12-15.
### 4. Where
`firmware/AMCS-DigitalTwin/AMCS-DigitalTwin.ino`, `src/app/page.tsx`.
### 5. Why
`maintainNetwork()` blocked MQTT when `MQTT_ENABLED` was `false` even after `SET_NET`, and users needed Epson/Bambu-style Wi-Fi scanning + clear distinction between ESP32 Wi-Fi provisioning and browser-to-server `Server / DB` monitoring.
### 6. How
1. Updated `maintainNetwork()` to check `(!MQTT_ENABLED && !wifiProvisioned)` and connect/publish/subscribe using `netDeviceId`, `topicStatus`, and `topicCmd`.
2. Added `SCAN_WIFI` handler (`WiFi.scanNetworks()`) and `lastWifiConnected` transition refresh on `D:Sys`.
3. Added `Scan Wi-Fi` + `Hidden Network` toggle in `Setup` and renamed `Wi-Fi / WS` to `Server / DB`.

---

## CS-16: TFT `B:H2O`/`D:Sys` Cleanup, NVS `device_id` & Connection UX
### 1. What
Added NVS `"net"` `dev_id` (`netDeviceId`) + runtime `wifiProvisioned` activation on `SET_NET` in `AMCS-DigitalTwin.ino`, moved `WaterT` to `B:H2O`, decluttered `D:Sys` to 5 non-overlapping lines (`OK`/`-`), and added `Device ID` space-sanitization, an `Active Device` selector, `Wi-Fi / WS` feedback toast, and a collapsible `How to Connect` guide in `src/app/page.tsx`.
### 2. Who
Edge Firmware & Frontend maintainers.
### 3. When
2026-12-15.
### 4. Where
`firmware/AMCS-DigitalTwin/AMCS-DigitalTwin.ino`, `src/app/page.tsx`.
### 5. Why
`D:Sys` wrapped/overlapped in vertical orientation, `SET_NET` lacked `device_id` persistence and runtime Wi-Fi activation when `WIFI_ENABLED` was `false`, and `Wi-Fi / WS` gave no feedback when the server was unreachable.
### 6. How
1. Saved `dev_id` in NVS `"net"`, dynamically built `topicTelem`/`topicCmd`/`topicStatus`, and triggered `WiFi.begin()` + `mqtt.setServer()` on `SET_NET`.
2. Moved `WaterT` to `B:H2O` (`navTop - 11`) and simplified `D:Sys` to `Dev`, `WiFi`, `ADS/RTC/SD`, `DHT/H2O/Key`, and `Up`.
3. Added `cfgDeviceId` space-to-`-` sanitization, `activeDeviceId` selector, `wsFeedback` toast, and collapsible `EN`/`ID` connection guide in `Setup`.

---

## CS-15: MicroSD Edge Buffer (`DUMP_SD`), Module Health & Idempotent Sync
### 1. What
Added a non-blocking microSD edge buffer (`/queue.jsonl` on `SD_CS = 13`), `DUMP_SD` serial replay command, live module health reporting (`ads`, `rtc`, `sd`, `dht`, `h2o`) on TFT `D:Sys` and telemetry JSON, idempotent `(device_id, time)` DB ingestion, and a `Sync SD Logs` button in `History` and `Setup`.
### 2. Who
Edge Firmware, Backend & Frontend maintainers.
### 3. When
2026-12-15.
### 4. Where
`firmware/AMCS-DigitalTwin/AMCS-DigitalTwin.ino`, `backend/services/timescaledb_service.py`, `backend/tests/test_backend.py`, `src/app/page.tsx`.
### 5. Why
Offline bench/field runs lose telemetry when the host is disconnected, and replaying SD logs twice must not duplicate TimescaleDB rows.
### 6. How
1. Pulled `TFT_CS` `HIGH` before `SD.begin(SD_CS)` on shared VSPI so TFT and microSD never collide, and appended 60 s JSONL frames to `/queue.jsonl`.
2. Added `DUMP_SD` streaming with `esp_task_wdt_reset()` and `/queue.jsonl` cleanup upon completion.
3. Added `_parse_recorded_at()` and `(device_id, time)` existence check in `insert_telemetry()` + `test_insert_telemetry_idempotent_on_ts`, and wired `Sync SD Logs` + `Modules` badges in `src/app/page.tsx`.

---

## CS-14: 1:1 FluffyTree Shaders (`three@0.186`), Sky Parity & HUD Cleanup
### 1. What
Matched `fluffytree-threejs/index.html` shaders, shadows, and sky/lighting 1:1 in `SceneViewer.tsx` on `three@0.186.1`, removed Light/Dark mode switching across `SceneViewer.tsx` and `page.tsx` (enforcing white HUD text on `#87CEEB` sky with `bg-black/65` floating pills), anchored the Telemetry card at `top-36 right-14`, wired `COPY[lang]` into Telemetry/History/Setup, and removed dead `.GLB`/pump-dispatch handlers.
### 2. Who
3D Graphics & Frontend maintainers.
### 3. When
2026-12-14.
### 4. Where
`src/components/SceneViewer.tsx`, `src/app/page.tsx`, `src/middleware.ts` (`blob:` in `connect-src`).
### 5. Why
`three@0.186.1` requires 6 arguments in `getShadow()` (adding `directionalLightShadows[0].shadowIntensity`) and enables `THREE.ColorManagement` by default, while extra tinted directional lights, `ContactShadows`, and missing opaque/grass shadow hooks washed out the stylized colors compared to `index.html`.
### 6. How
1. Used `rawHexColor()` for grass (`#009b00` → `#00ff4a`), canopy (`#001d33`, `healthScore`-driven `#21ff08`, `#8cff00`), and updated all 3 shader paths (`Landscape005_1` grass, `NOVA_COPA*` canopy with Perlin `cnoise` wind + `uTreeCenter` post-`<Center>` sync, and opaque meshes) with `three@0.186.1` 6-arg `getShadow()`.
2. Locked lighting to `#87CEEB` background, `ambientLight` `1.5`, single `directionalLight` `1.5` (45°/60°), and `golden_gate_hills_1k.hdr` (`0.5`), preserving `0 FPS` idle `frameloop="demand"`.
3. Removed `theme` / Light-Dark state in `page.tsx`, kept white text + `suppressHydrationWarning` clock, wired `COPY[lang]` into Telemetry/History/Setup, and deleted dead state/handlers.
4. **Addendum (2026-12-15):** Added `<fogExp2 attach="fog" args={["#87CEEB", 0.045]} />`, `<hemisphereLight args={["#bae6fd", "#365314", 0.55]} />`, rear rim `<directionalLight position={[-4.5, 4.0, -5.0]} intensity={0.75} color="#fef08a" />`, and balanced `ambientLight` (`0.95`) + primary `directionalLight` (`1.45`) in `SceneViewer.tsx`.
### 1. What
Redesigned `src/app/page.tsx` into a cozy minimalist HUD inspired by *gogh*—using pure translucent black floating pills (`bg-black/65 backdrop-blur-md border border-white/15`), a 44×44px circular left icon rail, a bottom-left `Day, Month Date` + `HH:MM` clock, a bottom-center `Serial` / `Wi-Fi / WS` dock, and an `EN` / `ID` localization toggle.
### 2. Who
Frontend & UX maintainers.
### 3. When
2026-12-13.
### 4. Where
`src/app/page.tsx` (paired with `0 FPS` idle `DemandDriver` in `src/components/SceneViewer.tsx`).
### 5. Why
To eliminate visual clutter and cold slate/blue tints while keeping the 3D Digital Twin viewport calm, readable, and approachable in both English and Indonesian.
### 6. How
1. Added `COPY` (`en` / `id`) dictionary and `lang` state with a top-right `EN`/`ID` toggle.
2. Replaced the left sidebar with `44×44px` `rounded-full` circular icon buttons (`Twin`, `History`, `Setup`) and added the bottom-left clock + bottom-center `Serial` / `Wi-Fi / WS` pill dock.
### 1. What
Added a minimalist 52px left icon sidebar (`3D Digital Twin`, `Historical Telemetry & Logs`, `Hardware & Server Setup`), `GET /api/telemetry/export.csv` + `raw`/`1m`/`5m`/`1h`/`1d` history intervals, and NVS-persisted `SET_NET` Wi-Fi/MQTT provisioning in `firmware/AMCS-DigitalTwin.ino`.
### 2. Who
BRIN researchers (historical data & CSV export) and field deployers (zero-reflash Wi-Fi/broker setup).
### 3. When
2026-12-08 (after live USB Serial hardware verification).
### 4. Where
`backend/services/timescaledb_service.py`, `backend/app.py`, `src/app/page.tsx`, `firmware/AMCS-DigitalTwin.ino`.
### 5. Why
USB Serial resets the ESP32 on connect and disconnects on page refresh; researchers need persistent Wi-Fi/MQTT telemetry, time-bucketed history (`Seconds` to `Days`), CSV export, and a zero-friction setup UI.
### 6. How
1. Extended `build_history_query()` for `raw`, `1m`, `5m`, `1h`, and `1d` intervals and added `GET /api/telemetry/export.csv`.
2. Added the 52px sidebar and Views 2 & 3 in `src/app/page.tsx`.
3. Added `Preferences` `"net"` namespace + `SET_NET` serial JSON handler in `firmware/AMCS-DigitalTwin.ino`.
### 1. What
Eliminated version drift between the local Windows development environment and Docker by upgrading the All-In-One `Dockerfile` and `docker-compose.yml` from `Node 18 + PG 15/16` to `Node 22 + Python 3.12 + PostgreSQL 18 + TimescaleDB 2.32.2 + pgvector 0.8.7`.
### 2. Who
Backend, DevOps, and Database maintainers.
### 3. When
2026-12-07 (during `dev` channel container verification).
### 4. Where
`Dockerfile`, `docker-compose.yml`, and `docs/ARCHITECTURE.md` / `docs/TOOLS.md`.
### 5. Why
- The previous `Dockerfile` used `node:18-bullseye-slim` (causing Next.js 16 `>=20.9.0` startup failure) and `postgresql-15` (lagging behind local PostgreSQL 18).
- Pinning `postgresql-18`, `postgresql-18-pgvector` (`0.8.7`), and `timescaledb-2-postgresql-18` (`2.32.2`) via PGDG and TimescaleDB apt repositories—with `shared_preload_libraries = 'timescaledb'`—gives 1:1 parity with local PG18 while keeping true TimescaleDB hypertables (`sensor_telemetry`, `actuator_logs`) active in Docker.
### 6. How
1. Updated `Dockerfile` to `node:22-bookworm-slim` + `python:3.12-slim-bookworm` + PGDG/TimescaleDB apt repos installing `postgresql-18`, `postgresql-18-pgvector`, and `timescaledb-2-postgresql-18`.
2. Updated `docker-compose.yml` `db` service image to `timescale/timescaledb-ha:pg18`.
3. Verified `docker build -t brin-smartgarden:pg18-parity .` and container smoke test (`\dx` showing `timescaledb 2.32.2` and `vector 0.8.7`, both hypertables created, Next.js `:3000` `200 OK`, FastAPI `:8000/health` `ok`).
   - **Local Non-Docker Note:** On Windows PG 18.x, `timescaledb-2.32.1.dll` can hit a minor-build ABI mismatch (`The specified procedure could not be found`), whereas Linux Docker (`timescaledb-2-postgresql-18` `2.32.2`) matches exact PG 18 headers. Local non-Docker users (`python main.py`) automatically use the standard PostgreSQL `date_trunc` / 5-minute bucket fallback in `timescaledb_service.py` with zero setup friction.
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

> [!NOTE]
> **TimescaleDB Sensitivity Reminder:** `timescaledb` in `shared_preload_libraries` is strictly coupled to the exact PostgreSQL major version. A mismatched `timescaledb.dll` (or leftover `timescaledb.*` tuning keys in `postgresql.conf`) will prevent the entire PostgreSQL service from booting. Keep native Windows PostgreSQL free of `timescaledb` in `shared_preload_libraries` and use Docker (`timescale/timescaledb-ha:pg16`) when TimescaleDB hypertables are needed.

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

---

## CS-07: Firmware Serial-JSON & HMI Unification
### 1. What
The physically verified bench sketch (`AMCS-Test.ino`: ST7735S TFT, 4x4 I2C keypad, relay board) had no machine interface, while `firmware/AMCS-DigitalTwin.ino`, `serial_bridge.py`, and the Web HUD spoke a different, incompatible JSON schema (`device_id`, `air_temp`, `manual_pump`, 7,200,000 ms cap).
### 2. Who
Firmware, backend, and Web 3D frontend maintainers.
### 3. Where
`firmware/AMCS-DigitalTwin.ino`, `backend/services/serial_bridge.py`, `backend/services/timescaledb_service.py`, `backend/app.py`, and `src/app/page.tsx`.
### 4. When
2026-12-02, before the first hardware-in-the-loop test of the Web HUD.
### 5. Why
A schema mismatch would have made every HUD pump command a silent no-op and dropped all telemetry at validation. The 7,200,000 ms backend cap also exceeded the 30 s hardware ceiling (`MAX_PUMP_MS`) enforced by the firmware.
### 6. How
- Replaced the firmware with the bench-verified HMI plus a non-blocking relay engine (`pumpOffAt[]`), a dependency-free JSON command parser, and compact telemetry (`null` instead of `NaN`).
- Added `normalize_firmware_telemetry()`, `to_firmware_command()`, and `stop_all_firmware_command()`; `serial_bridge.parse_serial_line()` now separates telemetry, acks, and noise.
- Added `POST /api/actuators/stop-all`, lowered `MAX_PUMP_DURATION_MS` to `30_000`, and rewired the HUD (`mergeTelemetry`, `{"cmd":"PUMP"}`, `{"cmd":"STOP_ALL"}`).
- Documented physical optocoupler relay isolation: jumpers `S1–S4` set to `L` (Active-LOW), `COM1–COM3` bridged to external battery `+`, `NO1–NO3` wired to Kamoer pump `+` leads, `NC1–NC3` & Channel 4 empty, and all pump `-` leads tied directly to external battery `-` outside the relay board.
- Added unit tests for normalization, command translation, serial line classification, and the stop-all endpoint.

---

## CS-08: DS3231 Offline RTC, Wi-Fi MQTT & Salvaged Peripheral Audit
### 1. What
Added offline 24/7 timekeeping (`ZS-042 DS3231` RTC at `0x68`), non-blocking `WiFi.h` + `PubSubClient` MQTT with LWT, 10 s hardware Task Watchdog (`esp_task_wdt`), I2C bus lockup recovery, 5-sample median + EMA ($\alpha = 0.25$) filtering, and documented `TS-300B` exclusion.
### 2. Who
Embedded firmware & hardware integration team.
### 3. Where
`firmware/AMCS-DigitalTwin.ino`, `docs/ARCHITECTURE.md`, and `docs/TOOLS.md`.
### 4. When
2026-12-03 / 2026-12-04 (Progress Report 37 & Week 3 BRIN Review).
### 5. Why
Untethered greenhouse operation requires accurate offline timestamps, automatic recovery from I2C/bus stalls, EMI-resistant pH/TDS filtering, and graceful handling of the missing `TS-300B` `G-A-D-V` conditioning PCB.
### 6. How
- Wired `ZS-042 DS3231` (`0x68`) on the shared `3.3V` I2C bus (`GPIO 21/22`) and included `device_id` + `ts` in every telemetry frame.
- Implemented `recoverI2CBus()` (9-clock `SCL` pulse + STOP), `esp_task_wdt_init(10, true)`, async `DS18B20` (`setWaitForConversion(false)`), and MQTT LWT on `brin/water/ESP32-AMCS-01/status`.

---

## CS-09: Live Telemetry Hydration, Simulation Isolation & Dual-Channel Update Checker
### 1. What
Eliminated hardcoded mock sensor defaults in `src/app/page.tsx`, isolated demo sliders behind `Simulation Mode`, and hardened `GET /api/system/check-update` with `parse_ver_tuple()` and lowercase 7-char SHA normalization.
### 2. Who
Full-stack & release engineering maintainers.
### 3. Where
`src/app/page.tsx`, `backend/app.py`, `backend/tests/test_backend.py`, and `.github/workflows/docker-publish.yml`.
### 4. When
2026-12-07 on branch `dev`.
### 5. Why
Mock defaults triggered false stress chlorosis before live telemetry arrived, and naive string comparison (`v0.1.0` vs `0.1.0` or 40-char vs 7-char SHA) caused false-positive update alerts.
### 6. How
- Replaced `INITIAL_TELEMETRY` with `EMPTY_TELEMETRY` (`null` → `--`), hydrated from `GET /api/telemetry/latest`, and gated demo sliders behind `Simulation Mode (Demo Override)`.
- Added `parse_ver_tuple()` for `channel=stable` and lowercase 7-char `[:7].lower()` SHA normalization for `channel=dev`.

---

## CS-10: GHCR CI/CD on SHA-256 Repo & All-In-One Dockerfile
### 1. What
GitHub Actions `Build and Push Docker Image to GHCR` failed at `actions/checkout@v4`, and `Dockerfile` failed on `apt-get install postgresql-15-pgvector` in Debian Bookworm.
### 2. Who
DevOps / release pipeline maintainers.
### 3. Where
`.github/workflows/docker-publish.yml`, `Dockerfile`, and `db/init.sql`.
### 4. When
2026-12-07 on branch `dev`.
### 5. Why
`actions/checkout@v4` does not cleanly support Git `SHA-256` repositories, and `postgresql-15-pgvector` is not in Debian Bookworm's default apt repositories.
### 6. How
- Replaced `actions/checkout@v4` with direct `git clone --depth 1 --branch "${GITHUB_REF_NAME}"` using `GITHUB_TOKEN` (preserving `SHA-256`).
- Removed `postgresql-15-pgvector` from `Dockerfile` and wrapped `CREATE EXTENSION IF NOT EXISTS vector;` in `db/init.sql` inside `DO $$ ... EXCEPTION WHEN OTHERS $$`.
