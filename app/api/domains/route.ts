import { and, desc, eq, inArray } from "drizzle-orm";
import { ensureSchema, getDb } from "../../../db";
import { crawlAttempts, detections, domainChanges, domains, evidence } from "../../../db/schema";

export const runtime = "edge";

export async function GET() {
  await ensureSchema();
  const db = getDb();
  const domainRows = await db.select().from(domains).orderBy(desc(domains.lastCrawledAt)).limit(100);
  if (!domainRows.length) return Response.json({ domains: [], stats: { domains: 0, attempts: 0, successful: 0, failed: 0, detections: 0, averageLatencyMs: 0 } });

  const ids = domainRows.map(row => row.id);
  const [detectionRows, attemptRows, changeRows] = await Promise.all([
    db.select().from(detections).where(and(inArray(detections.domainId, ids), eq(detections.isCurrent, true))).orderBy(desc(detections.confidence)),
    db.select().from(crawlAttempts).where(inArray(crawlAttempts.domainId, ids)).orderBy(desc(crawlAttempts.finishedAt)),
    db.select().from(domainChanges).where(inArray(domainChanges.domainId, ids)).orderBy(desc(domainChanges.detectedAt)),
  ]);
  const detectionIds = detectionRows.map(row => row.id);
  const evidenceRows = detectionIds.length ? await db.select().from(evidence).where(inArray(evidence.detectionId, detectionIds)) : [];

  const items = domainRows.map(domain => {
    const tech = detectionRows.filter(row => row.domainId === domain.id);
    const latestChange = changeRows.find(row => row.domainId === domain.id);
    const history = attemptRows.filter(row => row.domainId === domain.id).slice(0, 10);
    return {
      id: domain.id,
      name: domain.hostname,
      title: domain.title || domain.normalizedUrl,
      description: domain.description,
      url: domain.normalizedUrl,
      status: domain.lastHttpStatus ?? 0,
      latency: domain.lastLatencyMs ?? 0,
      lastCrawledAt: domain.lastCrawledAt,
      errorType: domain.lastErrorType,
      confidence: tech.length ? Math.round(Math.max(...tech.map(row => row.confidence)) * 100) : 0,
      technologies: tech.map(row => row.technology),
      detections: tech.map(row => ({ technology: row.technology, confidence: row.confidence, evidence: evidenceRows.filter(item => item.detectionId === row.id) })),
      change: latestChange ? formatChange(latestChange.eventType, latestChange.technology) : "Baseline crawl",
      tone: latestChange?.eventType === "technology_removed" ? "removed" : latestChange?.eventType === "technology_added" ? "added" : "updated",
      latestChange: latestChange ?? null,
      history,
    };
  });
  const successful = attemptRows.filter(row => row.status === "succeeded").length;
  const latencies = attemptRows.map(row => row.durationMs).filter(value => value > 0);
  return Response.json({ domains: items, stats: { domains: domainRows.length, attempts: attemptRows.length, successful, failed: attemptRows.length - successful, detections: detectionRows.length, averageLatencyMs: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : 0 } });
}

function formatChange(eventType: string, technology: string | null) {
  if (eventType === "technology_added") return `Added ${technology}`;
  if (eventType === "technology_removed") return `Removed ${technology}`;
  if (eventType === "title_changed") return "Title changed";
  return "Baseline crawl";
}
