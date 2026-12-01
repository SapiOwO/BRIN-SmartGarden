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

## 4. Verification
```bash
npm run lint && npm run build
pytest backend/tests
```
