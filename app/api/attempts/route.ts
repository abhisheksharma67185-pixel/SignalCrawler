import { desc, eq } from "drizzle-orm";
import { ensureSchema, getDb } from "../../../db";
import { crawlAttempts, domains } from "../../../db/schema";

export const runtime = "edge";

export async function GET() {
  await ensureSchema();
  const db = getDb();
  const rows = await db.select({
    id: crawlAttempts.id,
    jobId: crawlAttempts.jobId,
    domainId: crawlAttempts.domainId,
    domain: domains.hostname,
    title: domains.title,
    status: crawlAttempts.status,
    httpStatus: crawlAttempts.httpStatus,
    durationMs: crawlAttempts.durationMs,
    errorType: crawlAttempts.errorType,
    finalUrl: crawlAttempts.finalUrl,
    startedAt: crawlAttempts.startedAt,
    finishedAt: crawlAttempts.finishedAt,
  }).from(crawlAttempts).innerJoin(domains, eq(crawlAttempts.domainId, domains.id)).orderBy(desc(crawlAttempts.finishedAt)).limit(250);

  return Response.json({ attempts: rows, total: rows.length });
}
