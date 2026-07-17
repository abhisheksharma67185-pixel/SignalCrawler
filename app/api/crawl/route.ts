import { and, eq } from "drizzle-orm";
import { ensureSchema, getDb } from "../../../db";
import { crawl, CrawlError, normalizeUrl } from "../../../lib/crawler";
import { parsePriority, priorityConcurrency, RATE_LIMIT_JOBS, RATE_LIMIT_WINDOW_MS } from "../../../lib/job-policy";
import { crawlAttempts, crawlJobs, crawlRateLimits, detections, domainChanges, domains, evidence, rawSnapshots } from "../../../db/schema";

export const runtime = "edge";

export async function POST(request: Request) {
  await ensureSchema();
  const rateLimit = await enforceRateLimit(request);
  if (!rateLimit.allowed) return Response.json({ error: "Crawl limit reached. Try again after the current 15-minute window." }, { status: 429, headers: { "retry-after": String(rateLimit.retryAfterSeconds) } });

  let payload: { domains?: string[]; priority?: "low" | "normal" | "high" };
  try { payload = await request.json() as { domains?: string[]; priority?: "low" | "normal" | "high" }; }
  catch { return Response.json({ error: "Expected a JSON request body" }, { status: 400 }); }

  const requested = [...new Set((payload.domains ?? []).map(value => value.trim()).filter(Boolean))];
  if (!requested.length) return Response.json({ error: "At least one domain is required" }, { status: 400 });
  if (requested.length > 20) return Response.json({ error: "The hosted crawler accepts up to 20 domains per job" }, { status: 400 });
  const priority = parsePriority(payload.priority);
  if (!priority) return Response.json({ error: "Priority must be low, normal, or high" }, { status: 400 });

  const db = getDb();
  const jobId = crypto.randomUUID();
  await db.insert(crawlJobs).values({ id: jobId, requestedCount: requested.length });

  const concurrency = priorityConcurrency(priority);
  const results: Awaited<ReturnType<typeof processDomain>>[] = [];
  for (let index = 0; index < requested.length; index += concurrency) {
    results.push(...await Promise.all(requested.slice(index, index + concurrency).map(input => processDomain(db, jobId, input))));
  }

  const completed = results.filter(result => result.status === "succeeded").length;
  const failed = results.length - completed;
  await db.update(crawlJobs).set({ status: failed === requested.length ? "failed" : "succeeded", completedCount: completed, failedCount: failed, finishedAt: new Date().toISOString() }).where(eq(crawlJobs.id, jobId));

  return Response.json({ jobId, priority, concurrency, requested: requested.length, completed, failed, results, rateLimit: { remaining: rateLimit.remaining } }, { status: 201 });
}

async function enforceRateLimit(request: Request) {
  const identity = request.headers.get("oai-authenticated-user-email") || request.headers.get("cf-connecting-ip") || "anonymous";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity.toLowerCase()));
  const key = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
  const db = getDb();
  const now = new Date();
  const existing = await db.select().from(crawlRateLimits).where(eq(crawlRateLimits.key, key)).limit(1);
  const record = existing[0];
  const elapsed = record ? now.getTime() - new Date(record.windowStart).getTime() : RATE_LIMIT_WINDOW_MS;
  if (record && elapsed < RATE_LIMIT_WINDOW_MS && record.requestCount >= RATE_LIMIT_JOBS) {
    return { allowed: false, remaining: 0, retryAfterSeconds: Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - elapsed) / 1000)) };
  }
  const requestCount = !record || elapsed >= RATE_LIMIT_WINDOW_MS ? 1 : record.requestCount + 1;
  const windowStart = !record || elapsed >= RATE_LIMIT_WINDOW_MS ? now.toISOString() : record.windowStart;
  await db.insert(crawlRateLimits).values({ key, windowStart, requestCount, updatedAt: now.toISOString() }).onConflictDoUpdate({ target: crawlRateLimits.key, set: { windowStart, requestCount, updatedAt: now.toISOString() } });
  return { allowed: true, remaining: RATE_LIMIT_JOBS - requestCount, retryAfterSeconds: 0 };
}

async function processDomain(db: ReturnType<typeof getDb>, jobId: string, input: string) {
  const startedAt = new Date().toISOString();
  let normalized: URL;
  try { normalized = normalizeUrl(input); }
  catch (error) { return { input, status: "failed", errorType: "INVALID_URL", message: error instanceof Error ? error.message : "Invalid URL" }; }

  const domainId = crypto.randomUUID();
  const [domain] = await db.insert(domains).values({ id: domainId, hostname: normalized.hostname, normalizedUrl: normalized.href }).onConflictDoUpdate({ target: domains.hostname, set: { normalizedUrl: normalized.href } }).returning();
  const attemptId = crypto.randomUUID();

  try {
    const result = await crawl(normalized.href);
    const now = new Date().toISOString();
    const priorRows = await db.select().from(detections).where(and(eq(detections.domainId, domain.id), eq(detections.isCurrent, true)));
    const priorTechnologies = new Set(priorRows.map(row => row.technology));
    const nextTechnologies = new Set(result.detections.map(item => item.technology));
    const priorDomain = await db.select().from(domains).where(eq(domains.id, domain.id)).limit(1);

    await db.insert(crawlAttempts).values({ id: attemptId, jobId, domainId: domain.id, status: "succeeded", httpStatus: result.status, durationMs: result.durationMs, finalUrl: result.finalUrl, startedAt, finishedAt: now });
    await db.insert(rawSnapshots).values({ id: crypto.randomUUID(), attemptId, contentHash: result.contentHash, contentBytes: result.contentBytes, contentType: result.contentType, htmlExcerpt: result.htmlExcerpt });
    await db.update(detections).set({ isCurrent: false }).where(and(eq(detections.domainId, domain.id), eq(detections.isCurrent, true)));

    for (const detection of result.detections) {
      const detectionId = crypto.randomUUID();
      await db.insert(detections).values({ id: detectionId, domainId: domain.id, attemptId, technology: detection.technology, confidence: detection.confidence, detectedAt: now });
      if (detection.evidence.length) await db.insert(evidence).values(detection.evidence.map(item => ({ id: crypto.randomUUID(), detectionId, ...item })));
    }

    const changes: Array<{ eventType: string; technology?: string; beforeValue?: string; afterValue?: string }> = [];
    if (priorRows.length) {
      for (const technology of nextTechnologies) if (!priorTechnologies.has(technology)) changes.push({ eventType: "technology_added", technology });
      for (const technology of priorTechnologies) if (!nextTechnologies.has(technology)) changes.push({ eventType: "technology_removed", technology });
      const oldTitle = priorDomain[0]?.title ?? "";
      if (oldTitle && result.title && oldTitle !== result.title) changes.push({ eventType: "title_changed", beforeValue: oldTitle, afterValue: result.title });
    } else {
      changes.push({ eventType: "baseline_created", afterValue: `${result.detections.length} technologies detected` });
    }
    if (changes.length) await db.insert(domainChanges).values(changes.map(change => ({ id: crypto.randomUUID(), domainId: domain.id, attemptId, detectedAt: now, ...change })));

    await db.update(domains).set({ title: result.title, description: result.description, normalizedUrl: result.finalUrl, lastHttpStatus: result.status, lastLatencyMs: result.durationMs, lastErrorType: null, lastCrawledAt: now }).where(eq(domains.id, domain.id));
    return { input, hostname: result.hostname, status: "succeeded", httpStatus: result.status, durationMs: result.durationMs, technologies: result.detections.map(item => item.technology) };
  } catch (error) {
    const failure = error instanceof CrawlError ? error : new CrawlError("FETCH_ERROR", error instanceof Error ? error.message : "Crawl failed");
    const now = new Date().toISOString();
    await db.insert(crawlAttempts).values({ id: attemptId, jobId, domainId: domain.id, status: "failed", httpStatus: failure.status, durationMs: failure.durationMs, errorType: failure.type, startedAt, finishedAt: now });
    await db.update(domains).set({ lastHttpStatus: failure.status ?? null, lastLatencyMs: failure.durationMs, lastErrorType: failure.type, lastCrawledAt: now }).where(eq(domains.id, domain.id));
    return { input, hostname: normalized.hostname, status: "failed", errorType: failure.type, message: failure.message };
  }
}
