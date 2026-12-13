-- The sequence drives our counter-based short code generation.
-- Starting at 62^3 (238328) instead of 1 gives us a guaranteed
-- minimum 3-character code from day one instead of starting at "1".
CREATE SEQUENCE IF NOT EXISTS url_id_seq START WITH 238328;

-- Registered accounts. Must be created BEFORE urls, since urls.user_id references it.
-- id is UUID (not BIGSERIAL) because urls.user_id was already declared as UUID in the
-- original schema -- a foreign key needs both sides to be the same type.
-- gen_random_uuid() is built into Postgres 13+ (your compose file uses postgres:16),
-- so no extension needs to be enabled.
CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,           -- argon2id hash, never the raw password
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS urls (
  id BIGINT PRIMARY KEY DEFAULT nextval('url_id_seq'),
  short_code VARCHAR(12) UNIQUE NOT NULL,
  long_url TEXT NOT NULL,
  -- Was nullable ("no auth yet"). Shortening now requires login, so every url has an owner.
  user_id UUID NOT NULL REFERENCES users (id),
  idempotency_key UUID,                  -- used in Phase 2
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ
);

-- Fast lookups on redirect (this is the hottest read path in the whole system)
CREATE INDEX IF NOT EXISTS idx_urls_short_code ON urls (short_code);

-- Used by the analytics queries, which scope every aggregation to the logged-in
-- user's own urls (JOIN urls ON ... WHERE urls.user_id = $1).
CREATE INDEX IF NOT EXISTS idx_urls_user_id ON urls (user_id);

-- Enforces one successful create per idempotency key
CREATE UNIQUE INDEX IF NOT EXISTS idx_urls_idempotency_key
  ON urls (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Append-only click event log, populated by the Kafka consumer.
-- Kept as raw events (not a running counter) so we can later query
-- clicks per day/hour, not just a lifetime total.
CREATE TABLE IF NOT EXISTS click_events (
  id BIGSERIAL PRIMARY KEY,
  short_code VARCHAR(12) NOT NULL,
  clicked_at TIMESTAMPTZ NOT NULL,
  -- Analytics enrichment. The redirect handler publishes the raw values to Kafka and the
  -- CONSUMER derives device_type/country, keeping parsing work off the redirect path.
  user_agent  TEXT,                      -- raw User-Agent, kept so it can be reclassified later
  device_type TEXT,                      -- desktop | mobile | tablet | bot | unknown
  country     TEXT,                      -- ISO country code, 'unknown' if unresolvable
  referrer    TEXT,                      -- raw Referer header, NULL = direct traffic
  ip_address  INET                       -- source IP, used by the ML anomaly features
);

ALTER TABLE click_events ADD COLUMN IF NOT EXISTS event_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_click_events_event_id ON click_events(event_id);

CREATE INDEX IF NOT EXISTS idx_click_events_short_code ON click_events (short_code);

-- Time-series and per-link aggregations filter by short_code and bucket by clicked_at.
CREATE INDEX IF NOT EXISTS idx_click_events_short_code_clicked_at
  ON click_events (short_code, clicked_at);

-- The ML feature extraction groups by source IP over a time window.
CREATE INDEX IF NOT EXISTS idx_click_events_ip_clicked_at
  ON click_events (ip_address, clicked_at);

-- Written by the Python anomaly detector (ml/anomaly_detector.py), read by the analytics
-- API. One row per (source IP, scored window) -- not one per click -- so it stays small.
CREATE TABLE IF NOT EXISTS anomaly_scores (
  id                   BIGSERIAL PRIMARY KEY,
  ip_address           INET NOT NULL,
  window_start         TIMESTAMPTZ NOT NULL,
  window_end           TIMESTAMPTZ NOT NULL,
  clicks_per_min       DOUBLE PRECISION NOT NULL,
  request_freq         DOUBLE PRECISION NOT NULL,   -- clicks per second over the window
  avg_interarrival_sec DOUBLE PRECISION,            -- NULL when the IP had only one click
  unique_urls          INT NOT NULL,
  anomaly_score        DOUBLE PRECISION NOT NULL,   -- IsolationForest decision_function (lower = more anomalous)
  is_anomaly           BOOLEAN NOT NULL,
  scored_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The dashboard reads the most recent flagged windows first.
CREATE INDEX IF NOT EXISTS idx_anomaly_scores_window
  ON anomaly_scores (window_start DESC) WHERE is_anomaly = true;