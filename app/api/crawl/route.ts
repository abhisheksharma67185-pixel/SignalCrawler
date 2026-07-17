import { and, desc, eq } from "drizzle-orm";
import { ensureSchema, getDb } from "../../../db";
import { crawl, CrawlError, normalizeUrl } from "../../../lib/crawler";
import { crawlAttempts, crawlJobs, detections, domainChanges, domains, evidence, rawSnapshots } from "../../../db/schema";

export const runtime = "edge";

export async function POST(request: Request) {
  await ensureSchema();
  let payload: { domains?: string[] };
  try { payload = await request.json() as { domains?: string[] }; }
  catch { return Response.json({ error: "Expected a JSON request body" }, { status: 400 }); }

  const requested = [...new Set((payload.domains ?? []).map(value => value.trim()).filter(Boolean))];
  if (!requested.length) return Response.json({ error: "At least one domain is required" }, { status: 400 });
  if (requested.length > 20) return Response.json({ error: "The hosted crawler accepts up to 20 domains per job" }, { status: 400 });

  const db = getDb();
  const jobId = crypto.randomUUID();
  await db.insert(crawlJobs).values({ id: jobId, requestedCount: requested.length });

  const results = [];
  for (const input of requested) results.push(await processDomain(db, jobId, input));

  const completed = results.filter(result => result.status === "succeeded").length;
  const failed = results.length - completed;
  await db.update(crawlJobs).set({ status: failed === requested.length ? "failed" : "succeeded", completedCount: completed, failedCount: failed, finishedAt: new Date().toISOString() }).where(eq(crawlJobs.id, jobId));

  return Response.json({ jobId, requested: requested.length, completed, failed, results }, { status: 201 });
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
