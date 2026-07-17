import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

export function getDb() {
  if (!env.DB) {
    throw new Error(
      "Cloudflare D1 binding `DB` is unavailable. Set the `d1` field in .openai/hosting.json to `DB` or let your control plane inject the real binding values before using the database."
    );
  }

  return drizzle(env.DB, { schema });
}

let schemaReady: Promise<void> | null = null;

export function ensureSchema() {
  if (schemaReady) return schemaReady;
  const d1 = env.DB;
  schemaReady = d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS crawl_jobs (id text PRIMARY KEY NOT NULL, status text DEFAULT 'running' NOT NULL, requested_count integer NOT NULL, completed_count integer DEFAULT 0 NOT NULL, failed_count integer DEFAULT 0 NOT NULL, created_at text DEFAULT CURRENT_TIMESTAMP NOT NULL, finished_at text)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS crawl_rate_limits (key text PRIMARY KEY NOT NULL, window_start text NOT NULL, request_count integer DEFAULT 0 NOT NULL, updated_at text NOT NULL)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS domains (id text PRIMARY KEY NOT NULL, hostname text NOT NULL, normalized_url text NOT NULL, title text DEFAULT '' NOT NULL, description text DEFAULT '' NOT NULL, last_http_status integer, last_latency_ms integer, last_error_type text, last_crawled_at text, created_at text DEFAULT CURRENT_TIMESTAMP NOT NULL)`),
    d1.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS domains_hostname_uq ON domains (hostname)`),
    d1.prepare(`CREATE INDEX IF NOT EXISTS domains_last_crawled_idx ON domains (last_crawled_at)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS crawl_attempts (id text PRIMARY KEY NOT NULL, job_id text NOT NULL REFERENCES crawl_jobs(id), domain_id text NOT NULL REFERENCES domains(id), status text NOT NULL, http_status integer, duration_ms integer NOT NULL, error_type text, final_url text, started_at text NOT NULL, finished_at text NOT NULL)`),
    d1.prepare(`CREATE INDEX IF NOT EXISTS attempts_domain_time_idx ON crawl_attempts (domain_id, finished_at)`),
    d1.prepare(`CREATE INDEX IF NOT EXISTS attempts_error_time_idx ON crawl_attempts (error_type, finished_at)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS raw_snapshots (id text PRIMARY KEY NOT NULL, attempt_id text NOT NULL REFERENCES crawl_attempts(id), content_hash text NOT NULL, content_bytes integer NOT NULL, content_type text NOT NULL, html_excerpt text NOT NULL, created_at text DEFAULT CURRENT_TIMESTAMP NOT NULL)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS technology_detections (id text PRIMARY KEY NOT NULL, domain_id text NOT NULL REFERENCES domains(id), attempt_id text NOT NULL REFERENCES crawl_attempts(id), technology text NOT NULL, confidence real NOT NULL, is_current integer DEFAULT true NOT NULL, detected_at text NOT NULL)`),
    d1.prepare(`CREATE INDEX IF NOT EXISTS detections_current_tech_idx ON technology_detections (is_current, technology, confidence)`),
    d1.prepare(`CREATE INDEX IF NOT EXISTS detections_domain_idx ON technology_detections (domain_id, detected_at)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS technology_evidence (id text PRIMARY KEY NOT NULL, detection_id text NOT NULL REFERENCES technology_detections(id), kind text NOT NULL, value text NOT NULL, description text NOT NULL, weight real NOT NULL)`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS domain_changes (id text PRIMARY KEY NOT NULL, domain_id text NOT NULL REFERENCES domains(id), attempt_id text NOT NULL REFERENCES crawl_attempts(id), event_type text NOT NULL, technology text, before_value text, after_value text, detected_at text NOT NULL)`),
    d1.prepare(`CREATE INDEX IF NOT EXISTS changes_domain_time_idx ON domain_changes (domain_id, detected_at)`),
    d1.prepare(`CREATE INDEX IF NOT EXISTS changes_type_time_idx ON domain_changes (event_type, detected_at)`),
  ]).then(() => undefined).catch((error: unknown) => { schemaReady = null; throw error; });
  return schemaReady;
}
