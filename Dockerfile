# All-In-One Production Container (Next.js 16 + FastAPI + PostgreSQL 18 + TimescaleDB + pgvector)
FROM node:22-bookworm-slim AS frontend-builder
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

# Install PostgreSQL 18 + pgvector + TimescaleDB from official PGDG & TimescaleDB repos
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl ca-certificates gnupg lsb-release && \
    install -d /usr/share/postgresql-common/pgdg && \
    curl -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc --fail https://www.postgresql.org/media/keys/ACCC4CF8.asc && \
    echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list && \
    curl -fsSL https://packagecloud.io/timescale/timescaledb/gpgkey | gpg --dearmor -o /usr/share/keyrings/timescaledb.gpg && \
    echo "deb [signed-by=/usr/share/keyrings/timescaledb.gpg] https://packagecloud.io/timescale/timescaledb/debian/ bookworm main" > /etc/apt/sources.list.d/timescaledb.list && \
    apt-get update && apt-get install -y --no-install-recommends \
    postgresql-18 postgresql-18-pgvector timescaledb-2-postgresql-18 && \
    echo "shared_preload_libraries = 'timescaledb'" >> /etc/postgresql/18/main/postgresql.conf && \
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
