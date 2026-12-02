# SmartGarden BRIN — Autonomous Monitoring & Control System (AMCS) & Digital Twin

[![Next.js](https://img.shields.io/badge/Next.js-16.2-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![React Three Fiber](https://img.shields.io/badge/React_Three_Fiber-9.8-blue)](https://docs.pmnd.rs/react-three-fiber)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.165-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![PostgreSQL 18](https://img.shields.io/badge/PostgreSQL_18-pgvector_0.8.7-336791?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![TimescaleDB](https://img.shields.io/badge/TimescaleDB-2.32.1-FDB515)](https://www.timescale.com)
[![ESP32](https://img.shields.io/badge/ESP32-AMCS_Edge-E7352C?logo=espressif&logoColor=white)](https://www.espressif.com)

> **Zero-install Web 3D Digital Twin, real-time hydroponic telemetry, and closed-loop actuator control for BRIN (Badan Riset dan Inovasi Nasional).**  
> Stream live ESP32 sensor telemetry over USB Serial (`115200 bps`) or MQTT → Store & aggregate in PostgreSQL 18 + TimescaleDB + `pgvector` → Visualize 4-stage botanical growth and leaf-health stress in a physically based React Three Fiber 3D viewport.

---

## 📸 System Interface & Architecture

### Application Workflows & Views

| Full-Screen 3D Digital Twin Viewport | Telemetry & Actuator Control HUD |
|:-:|:-:|
| ![Full-Screen 3D Digital Twin](docs/images/dashboard_3d.png) | ![Telemetry & Actuator HUD](docs/images/telemetry_hud.png) |

| FastAPI Swagger & WebSocket API | ESP32 Hydroponic Hardware Bench |
|:-:|:-:|
| ![FastAPI Swagger UI](docs/images/swagger_api.png) | ![ESP32 Hardware Bench](docs/images/hardware_bench.png) |

---

## ⚡ Pipeline Latency & Performance Benchmark

| Pipeline Stage | Target Latency | Description |
|---|:---:|---|
| **Web Serial / MQTT Ingestion** | `< 5 ms` | Newline-delimited JSON (`115200 bps`) or Mosquitto QoS 0 |
| **Nernst pH & TDS Calibration** | `< 0.2 ms` | Temperature-compensated 2-point Nernst slope (`water_temp`) |
| **PostgreSQL / TimescaleDB Query** | `~3–8 ms` | `time_bucket()` hypertable aggregation (or `date_trunc` fallback) |
| **pgvector HNSW Search** | `~3.8 ms` | 384-dim `agronomy_embeddings` cosine similarity (`vector_cosine_ops`) |
| **R3F 60 FPS Render Loop** | `16.6 ms` | `ACESFilmicToneMapping`, Draco/Meshopt `.glb`, `THREE.MathUtils.damp` |

---

## 🗂️ Project Repository Architecture

```text
BRIN-SmartGarden/
├── backend/
│   ├── app.py                        <-- FastAPI server, WebSockets, /api/actuators/pump, /api/actuators/stop-all, /api/system/check-update
│   ├── config.py                     <-- Local-First PG18 (5432) & optional MQTT configuration
│   ├── requirements.txt
│   ├── services/
│   │   ├── timescaledb_service.py    <-- Dual-mode SQL (TimescaleDB time_bucket / PG18 date_trunc)
│   │   ├── analysis_engine.py        <-- Hydroponic health scoring (pH, TDS, water_temp)
│   │   ├── battery_ai.py             <-- Solar/battery autonomy risk assessment
│   │   ├── bmkg_service.py           <-- BMKG weather forecast client
│   │   ├── yolo_service.py           <-- Lazy-loaded YOLOv8 plant scan service
│   │   ├── scheduler.py              <-- Periodic risk evaluation
│   │   ├── mqtt_bridge.py            <-- Optional Mosquitto MQTT-to-DB bridge
│   │   ├── serial_bridge.py          <-- USB Serial (115200 bps) JSON bridge
│   │   └── raw_logger.py             <-- Raw JSONL wire logger (logs/raw_telemetry.jsonl)
│   └── tests/
│       └── test_backend.py           <-- Automated pytest integration & contract suite
├── src/
│   ├── app/
│   │   ├── globals.css               <-- Tailwind CSS v4 full-screen viewport setup
│   │   ├── layout.tsx                <-- Root metadata & dark theme shell
│   │   └── page.tsx                  <-- Minimalist HUD, Web Serial/WS, Sim sliders & Pump 1-3 controls
│   └── components/
│       └── SceneViewer.tsx           <-- R3F Canvas, Draco/Meshopt .glb loader, VRAM .dispose(), 4-stage shader
├── firmware/
│   └── AMCS-DigitalTwin.ino          <-- ESP32 firmware: TFT/keypad HMI + 115200 bps JSON Serial (PUMP / STOP_ALL, 30 s cap)
├── db/
│   └── init.sql                      <-- PostgreSQL 18 + pgvector + graceful TimescaleDB hypertables
├── mosquitto/
│   └── mosquitto.conf                <-- Eclipse Mosquitto TCP (1883) & WebSockets (9001)
├── docs/
│   ├── AGENT_DIRECTIVES.md
│   ├── ARCHITECTURE.md
│   ├── CASE_STUDIES.md
│   ├── QUICKSTART.md
│   ├── ROADMAP.md
│   ├── SESSION_STATE.md
│   └── TOOLS.md
├── .github/workflows/
│   └── docker-publish.yml            <-- Automated GHCR release workflow on v*.*.* tags
├── main.py                           <-- Unified single-terminal launcher (FastAPI + Next.js)
├── Dockerfile                        <-- All-In-One production container
├── Dockerfile.backend                <-- Standalone FastAPI container
├── Dockerfile.frontend               <-- Standalone Next.js container
└── docker-compose.yml                <-- Multi-container shipping stack (TimescaleDB + Mosquitto + App)
```

---

## How to Install 🚀

### Quick Start with Single All-In-One Docker Container 🐳

> [!WARNING]
> Always mount `-v smartgarden-data:/app/data` so your telemetry and configuration persist across container updates.

```bash
docker run -d -p 3000:3000 -p 8000:8000 -v smartgarden-data:/app/data --name smartgarden-twin --restart always ghcr.io/sapiowo/brin-smartgarden:latest
```

Access the 3D Digital Twin at **http://localhost:3000** and the FastAPI Swagger UI at **http://localhost:8000/docs**.

#### Managing Your Running Container 🛠️
- **Check Status:** `docker ps`
- **View Live Logs:** `docker logs -f smartgarden-twin`
- **Stop Container:** `docker stop smartgarden-twin`
- **Start Container:** `docker start smartgarden-twin`

#### Using the Dev Branch 🌙
> [!WARNING]
> The `:dev` tag contains bleeding-edge changes and may be unstable.
```bash
docker run -d -p 3000:3000 -p 8000:8000 -v smartgarden-data:/app/data --name smartgarden-twin-dev --restart always ghcr.io/sapiowo/brin-smartgarden:dev
```

---

### Installation via Python & Local Environment 🐍 (Local-First Development)

1. **Create & activate virtual environment:**
   ```powershell
   python -m venv backend\.venv
   .\backend\.venv\Scripts\Activate.ps1
   ```
2. **Install dependencies:**
   ```powershell
   pip install -r backend\requirements.txt
   npm install
   ```
3. **Configure `.env`:**
   ```powershell
   copy .env.example .env
   ```
4. **Launch unified single-terminal dev environment:**
   ```powershell
   python main.py
   ```

---

### Multi-Container Docker Compose 📦
```bash
docker compose up --build -d
```

---

## 🧪 Automated Testing & Verification

```powershell
.\backend\.venv\Scripts\python.exe -m pytest backend/tests -v
npm run lint && npm run build
```
