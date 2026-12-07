# All-In-One Production Container (Next.js 16 + FastAPI + PostgreSQL + pgvector)
FROM node:20-bookworm-slim AS frontend-builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install --legacy-peer-deps
COPY . .
RUN npm run build

FROM python:3.12-slim-bookworm
WORKDIR /app

ARG APP_CHANNEL=stable
ARG GIT_SHA=local
ENV APP_CHANNEL=${APP_CHANNEL} \
    GIT_SHA=${GIT_SHA}

RUN apt-get update && apt-get install -y --no-install-recommends \
    postgresql curl && \
    rm -rf /var/lib/apt/lists/*

COPY --from=frontend-builder /usr/local/bin/node /usr/local/bin/node

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

COPY --from=frontend-builder /app/.next ./.next
COPY --from=frontend-builder /app/node_modules ./node_modules
COPY --from=frontend-builder /app/package.json ./package.json
COPY backend/ ./backend/
COPY db/ ./db/

ENV POSTGRES_HOST=localhost \
    POSTGRES_PORT=5432 \
    POSTGRES_USER=postgres \
    POSTGRES_PASSWORD=postgres \
    POSTGRES_DB=smartgarden_twin \
    MQTT_ENABLED=false

EXPOSE 3000 8000
CMD ["sh", "-c", "service postgresql start && su - postgres -c \"psql -tc \\\"SELECT 1 FROM pg_database WHERE datname = 'smartgarden_twin'\\\" | grep -q 1 || psql -c \\\"CREATE DATABASE smartgarden_twin;\\\"\" && su - postgres -c \"psql -c \\\"ALTER USER postgres WITH PASSWORD 'postgres';\\\"\" && su - postgres -c \"psql -d smartgarden_twin -f /app/db/init.sql\" && uvicorn backend.app:app --host 0.0.0.0 --port 8000 & node node_modules/next/dist/bin/next start"]
