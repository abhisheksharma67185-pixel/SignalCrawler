export type CrawlPriority = "low" | "normal" | "high";

export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const RATE_LIMIT_JOBS = 10;

export function parsePriority(value: unknown): CrawlPriority | null {
  if (value === undefined) return "normal";
  return value === "low" || value === "normal" || value === "high" ? value : null;
}

export function priorityConcurrency(priority: CrawlPriority) {
  if (priority === "high") return 3;
  if (priority === "low") return 1;
  return 2;
}
