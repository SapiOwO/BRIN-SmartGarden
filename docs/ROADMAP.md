---
title: "Project Roadmap"
date: 2026-12-01
tags:
  - roadmap
  - milestones
---

# Roadmap

## Completed
- **Phase 1 — Full-Screen 3D Viewer:** Next.js 16 + React Three Fiber + Three.js, studio lighting, Dark/Light toggle, `.glb` drag-and-drop, and two-way synced zoom slider.
- **Phase 2 — Tier 3 Migration:** `docker-compose.yml` (`timescale/timescaledb-ha:pg16` + `mosquitto`), `db/init.sql`, FastAPI backend, MQTT/Serial bridges, and `pytest` suite.
- **Phase 3 — Tier 4 Digital Twin HUD:** Telemetry overlay, 4-stage botanical scaling, leaf health tinting, and Web Serial / WebSocket ingestion.

## Planned
- **Phase 4 — Blender 5.3 Asset Pipeline:** Import 4 discrete `.glb` botanical growth stages.
- **Phase 5 — Agronomy RAG:** Populate `agronomy_embeddings` (`pgvector`) for anomaly similarity search.
