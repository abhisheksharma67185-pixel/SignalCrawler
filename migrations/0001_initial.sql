CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE crawl_status AS ENUM ('queued', 'running', 'succeeded', 'failed', 'dead_letter');

CREATE TABLE domains (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hostname text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active',
  crawl_priority smallint NOT NULL DEFAULT 50 CHECK (crawl_priority BETWEEN 1 AND 100),
  last_crawled_at timestamptz,
  next_crawl_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE crawl_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE,
  status crawl_status NOT NULL DEFAULT 'queued',
  priority smallint NOT NULL DEFAULT 50,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);

CREATE TABLE crawl_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  domain_id bigint NOT NULL REFERENCES domains(id),
  job_id uuid NOT NULL REFERENCES crawl_jobs(id),
  status crawl_status NOT NULL,
  http_status smallint,
  duration_ms integer,
  retry_count smallint NOT NULL DEFAULT 0,
  error_type text,
  worker_id text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (domain_id, job_id, retry_count)
);

CREATE TABLE pages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  crawl_attempt_id bigint NOT NULL REFERENCES crawl_attempts(id),
  normalized_url text NOT NULL,
  title text,
  description text,
  content_sha256 bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (crawl_attempt_id, normalized_url)
);

CREATE TABLE raw_snapshots (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  page_id bigint NOT NULL REFERENCES pages(id),
  storage_key text NOT NULL UNIQUE,
  content_encoding text NOT NULL DEFAULT 'gzip',
  byte_size integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE technologies (
  id smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL UNIQUE
);

CREATE TABLE technology_detections (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  domain_id bigint NOT NULL REFERENCES domains(id),
  technology_id smallint NOT NULL REFERENCES technologies(id),
  crawl_attempt_id bigint NOT NULL REFERENCES crawl_attempts(id),
  confidence numeric(4,3) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  first_seen_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  is_current boolean NOT NULL DEFAULT true,
  UNIQUE (domain_id, technology_id, crawl_attempt_id)
);

CREATE TABLE technology_evidence (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  detection_id bigint NOT NULL REFERENCES technology_detections(id) ON DELETE CASCADE,
  evidence_type text NOT NULL,
  value text NOT NULL,
  description text NOT NULL,
  weight numeric(4,3) NOT NULL
);

CREATE TABLE domain_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  domain_id bigint NOT NULL REFERENCES domains(id),
  crawl_attempt_id bigint NOT NULL REFERENCES crawl_attempts(id),
  event_type text NOT NULL,
  technology_id smallint REFERENCES technologies(id),
  before_value jsonb,
  after_value jsonb,
  detected_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE worker_heartbeats (
  worker_id text PRIMARY KEY,
  worker_type text NOT NULL,
  state text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}',
  heartbeat_at timestamptz NOT NULL
);

CREATE INDEX idx_domains_next_crawl ON domains (next_crawl_at, crawl_priority DESC) WHERE status = 'active';
CREATE INDEX idx_attempts_job_status ON crawl_attempts (job_id, status);
CREATE INDEX idx_attempts_failures ON crawl_attempts (error_type, finished_at DESC) WHERE status = 'failed';
CREATE INDEX idx_detections_current_stack ON technology_detections (technology_id, confidence DESC, domain_id) WHERE is_current;
CREATE INDEX idx_changes_domain_time ON domain_changes (domain_id, detected_at DESC);
CREATE INDEX idx_changes_type_time ON domain_changes (event_type, detected_at DESC);
CREATE INDEX idx_heartbeats_stale ON worker_heartbeats (heartbeat_at);

