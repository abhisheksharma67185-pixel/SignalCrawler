import { desc, eq } from "drizzle-orm";
import { ensureSchema, getDb } from "../../../db";
import { domainChanges, domains } from "../../../db/schema";

export const runtime = "edge";

export async function GET() {
  await ensureSchema();
  const db = getDb();
  const rows = await db.select({
    id: domainChanges.id,
    domainId: domainChanges.domainId,
    domain: domains.hostname,
    eventType: domainChanges.eventType,
    technology: domainChanges.technology,
    beforeValue: domainChanges.beforeValue,
    afterValue: domainChanges.afterValue,
    detectedAt: domainChanges.detectedAt,
  }).from(domainChanges).innerJoin(domains, eq(domainChanges.domainId, domains.id)).orderBy(desc(domainChanges.detectedAt)).limit(250);

  return Response.json({ changes: rows, total: rows.length });
}

