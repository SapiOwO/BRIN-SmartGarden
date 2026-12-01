# All-In-One Production Container (Next.js 16 + FastAPI + PostgreSQL)
FROM node:20-bookworm-slim AS frontend-builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM python:3.12-slim-bookworm
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    nodejs npm supervisor curl && \
    rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

COPY --from=frontend-builder /app/.next ./.next
COPY --from=frontend-builder /app/node_modules ./node_modules
COPY --from=frontend-builder /app/package.json ./package.json
COPY backend/ ./backend/
COPY db/ ./db/

EXPOSE 3000 8000
CMD ["sh", "-c", "uvicorn backend.app:app --host 0.0.0.0 --port 8000 & npm run start"]
