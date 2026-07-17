import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const crawlJobs = sqliteTable("crawl_jobs", {
  id: text("id").primaryKey(),
  status: text("status").notNull().default("running"),
  requestedCount: integer("requested_count").notNull(),
  completedCount: integer("completed_count").notNull().default(0),
  failedCount: integer("failed_count").notNull().default(0),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  finishedAt: text("finished_at"),
});

export const crawlRateLimits = sqliteTable("crawl_rate_limits", {
  key: text("key").primaryKey(),
  windowStart: text("window_start").notNull(),
  requestCount: integer("request_count").notNull().default(0),
  updatedAt: text("updated_at").notNull(),
});

export const domains = sqliteTable("domains", {
  id: text("id").primaryKey(),
  hostname: text("hostname").notNull(),
  normalizedUrl: text("normalized_url").notNull(),
  title: text("title").notNull().default(""),
  description: text("description").notNull().default(""),
  lastHttpStatus: integer("last_http_status"),
  lastLatencyMs: integer("last_latency_ms"),
  lastErrorType: text("last_error_type"),
  lastCrawledAt: text("last_crawled_at"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("domains_hostname_uq").on(table.hostname),
  index("domains_last_crawled_idx").on(table.lastCrawledAt),
]);

export const crawlAttempts = sqliteTable("crawl_attempts", {
  id: text("id").primaryKey(),
  jobId: text("job_id").notNull().references(() => crawlJobs.id),
  domainId: text("domain_id").notNull().references(() => domains.id),
  status: text("status").notNull(),
  httpStatus: integer("http_status"),
  durationMs: integer("duration_ms").notNull(),
  errorType: text("error_type"),
  finalUrl: text("final_url"),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at").notNull(),
}, (table) => [
  index("attempts_domain_time_idx").on(table.domainId, table.finishedAt),
  index("attempts_error_time_idx").on(table.errorType, table.finishedAt),
]);

export const rawSnapshots = sqliteTable("raw_snapshots", {
  id: text("id").primaryKey(),
  attemptId: text("attempt_id").notNull().references(() => crawlAttempts.id),
  contentHash: text("content_hash").notNull(),
  contentBytes: integer("content_bytes").notNull(),
  contentType: text("content_type").notNull(),
  htmlExcerpt: text("html_excerpt").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const detections = sqliteTable("technology_detections", {
  id: text("id").primaryKey(),
  domainId: text("domain_id").notNull().references(() => domains.id),
  attemptId: text("attempt_id").notNull().references(() => crawlAttempts.id),
  technology: text("technology").notNull(),
  confidence: real("confidence").notNull(),
  isCurrent: integer("is_current", { mode: "boolean" }).notNull().default(true),
  detectedAt: text("detected_at").notNull(),
}, (table) => [
  index("detections_current_tech_idx").on(table.isCurrent, table.technology, table.confidence),
  index("detections_domain_idx").on(table.domainId, table.detectedAt),
]);

export const evidence = sqliteTable("technology_evidence", {
  id: text("id").primaryKey(),
  detectionId: text("detection_id").notNull().references(() => detections.id),
  kind: text("kind").notNull(),
  value: text("value").notNull(),
  description: text("description").notNull(),
  weight: real("weight").notNull(),
});

export const domainChanges = sqliteTable("domain_changes", {
  id: text("id").primaryKey(),
  domainId: text("domain_id").notNull().references(() => domains.id),
  attemptId: text("attempt_id").notNull().references(() => crawlAttempts.id),
  eventType: text("event_type").notNull(),
  technology: text("technology"),
  beforeValue: text("before_value"),
  afterValue: text("after_value"),
  detectedAt: text("detected_at").notNull(),
}, (table) => [
  index("changes_domain_time_idx").on(table.domainId, table.detectedAt),
  index("changes_type_time_idx").on(table.eventType, table.detectedAt),
]);
