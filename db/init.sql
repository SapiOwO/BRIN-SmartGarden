-- SmartGarden BRIN — Local-First PostgreSQL 18 + pgvector + Graceful TimescaleDB
DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS vector;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pgvector extension not installed; skipping vector table.';
END $$;

DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS timescaledb;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'TimescaleDB extension not installed locally; using standard PostgreSQL tables.';
END $$;

-- 1. Time-Series Sensor Telemetry (Hypertable in Docker, standard table locally)
CREATE TABLE IF NOT EXISTS sensor_telemetry (
    time            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    device_id       TEXT NOT NULL,
    preset          TEXT NOT NULL DEFAULT 'Default',
    air_temp        DOUBLE PRECISION,
    air_hum         DOUBLE PRECISION,
    light_pct       INTEGER,
    water_ph        DOUBLE PRECISION,
    water_tds       DOUBLE PRECISION,
    turbidity       DOUBLE PRECISION NULL,
    water_temp      DOUBLE PRECISION,
    raw_ph_mv       DOUBLE PRECISION,
    raw_tds_v       DOUBLE PRECISION,
    raw_turb_v      DOUBLE PRECISION NULL,
    rssi            INTEGER,
    pump_1          SMALLINT NOT NULL DEFAULT 0,
    pump_2          SMALLINT NOT NULL DEFAULT 0,
    pump_3          SMALLINT NOT NULL DEFAULT 0,
    pump_4          SMALLINT NOT NULL DEFAULT 0,
    mode            TEXT NOT NULL DEFAULT 'usb_bench'
);

DO $$
BEGIN
    PERFORM create_hypertable('sensor_telemetry', 'time', chunk_time_interval => INTERVAL '1 day', if_not_exists => TRUE);
    ALTER TABLE sensor_telemetry SET (
        timescaledb.compress,
        timescaledb.compress_segmentby = 'device_id',
        timescaledb.compress_orderby = 'time DESC'
    );
    PERFORM add_compression_policy('sensor_telemetry', INTERVAL '7 days', if_not_exists => TRUE);
    PERFORM add_retention_policy('sensor_telemetry', INTERVAL '180 days', if_not_exists => TRUE);
EXCEPTION WHEN OTHERS THEN
    NULL;
END $$;

DO $$
BEGIN
    CREATE MATERIALIZED VIEW IF NOT EXISTS sensor_telemetry_5m
    WITH (timescaledb.continuous) AS
    SELECT
        time_bucket('5 minutes', time) AS bucket,
        device_id,
        AVG(air_temp) AS air_temp,
        AVG(air_hum) AS air_hum,
        AVG(light_pct) AS light_pct,
        AVG(water_ph) AS water_ph,
        AVG(water_tds) AS water_tds,
        AVG(water_temp) AS water_temp
    FROM sensor_telemetry
    GROUP BY bucket, device_id
    WITH NO DATA;

    PERFORM add_continuous_aggregate_policy(
        'sensor_telemetry_5m',
        start_offset => INTERVAL '1 hour',
        end_offset => INTERVAL '5 minutes',
        schedule_interval => INTERVAL '5 minutes',
        if_not_exists => TRUE
    );
EXCEPTION WHEN OTHERS THEN
    NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_telemetry_recorded_at
    ON sensor_telemetry (time DESC);
CREATE INDEX IF NOT EXISTS idx_sensor_telemetry_device_time
    ON sensor_telemetry (device_id, time DESC);

-- 2. Actuator Audit Logs
CREATE TABLE IF NOT EXISTS actuator_logs (
    time            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    device_id       TEXT NOT NULL,
    target          TEXT NOT NULL,
    action          TEXT NOT NULL,
    duration_ms     INTEGER NOT NULL,
    source          TEXT NOT NULL DEFAULT 'manual'
);

DO $$
BEGIN
    PERFORM create_hypertable('actuator_logs', 'time', if_not_exists => TRUE);
EXCEPTION WHEN OTHERS THEN
    NULL;
END $$;

-- 3. Device Calibration & Settings
CREATE TABLE IF NOT EXISTS device_settings (
    device_id       TEXT PRIMARY KEY,
    preset          TEXT NOT NULL DEFAULT 'Default',
    interval_ms     INTEGER NOT NULL DEFAULT 1000,
    p1_ph           DOUBLE PRECISION NOT NULL DEFAULT 6.86,
    p1_mv           DOUBLE PRECISION NOT NULL DEFAULT 1621.0,
    p2_ph           DOUBLE PRECISION NOT NULL DEFAULT 4.01,
    p2_mv           DOUBLE PRECISION NOT NULL DEFAULT 2117.0,
    tds_k           DOUBLE PRECISION NOT NULL DEFAULT 1.1013,
    turb_zero_v     DOUBLE PRECISION NOT NULL DEFAULT 2.1,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO device_settings (device_id, preset)
VALUES ('ESP32-AMCS-01', 'Default')
ON CONFLICT (device_id) DO NOTHING;

-- 4. Plant Presets & Optimal Thresholds
CREATE TABLE IF NOT EXISTS plant_presets (
    name            TEXT PRIMARY KEY,
    ph_min          DOUBLE PRECISION NOT NULL DEFAULT 5.5,
    ph_max          DOUBLE PRECISION NOT NULL DEFAULT 6.5,
    tds_min         DOUBLE PRECISION NOT NULL DEFAULT 500.0,
    tds_max         DOUBLE PRECISION NOT NULL DEFAULT 800.0,
    water_temp_max  DOUBLE PRECISION NOT NULL DEFAULT 28.0,
    target_days     INTEGER NOT NULL DEFAULT 30
);

INSERT INTO plant_presets (name, ph_min, ph_max, tds_min, tds_max, water_temp_max, target_days)
VALUES ('Default', 5.5, 6.5, 500.0, 800.0, 28.0, 30)
ON CONFLICT (name) DO NOTHING;

-- 5. Energy & Plant Scan Tables
CREATE TABLE IF NOT EXISTS energy_analyses (
    id              BIGSERIAL PRIMARY KEY,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    device_id       TEXT NOT NULL,
    risk_score      DOUBLE PRECISION NOT NULL,
    summary         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plant_scans (
    id              BIGSERIAL PRIMARY KEY,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    device_id       TEXT NOT NULL,
    label           TEXT NOT NULL,
    confidence      DOUBLE PRECISION NOT NULL,
    growth_stage    SMALLINT NOT NULL DEFAULT 1
);

-- 6. Agronomy Vector Embeddings (pgvector 384-dim)
CREATE TABLE IF NOT EXISTS agronomy_embeddings (
    id              BIGSERIAL PRIMARY KEY,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    source_type     TEXT NOT NULL,
    content         TEXT NOT NULL,
    embedding       vector(384) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agronomy_embeddings_hnsw
    ON agronomy_embeddings USING hnsw (embedding vector_cosine_ops);
