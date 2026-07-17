import assert from "node:assert/strict";
import test from "node:test";

import { CrawlError, normalizeUrl } from "../lib/crawler.ts";
import { parsePriority, priorityConcurrency, RATE_LIMIT_JOBS, RATE_LIMIT_WINDOW_MS } from "../lib/job-policy.ts";

test("normalizes public URLs and removes tracking parameters", () => {
  const url = normalizeUrl("Example.COM/path/?utm_source=test&b=2&a=1#section");
  assert.equal(url.href, "https://example.com/path?a=1&b=2");
});

test("rejects local and private crawl targets", () => {
  for (const target of ["localhost", "127.0.0.1", "10.0.0.8", "192.168.1.20", "service.local"]) {
    assert.throws(() => normalizeUrl(target), (error) => error instanceof CrawlError && error.type === "INVALID_URL");
  }
});

test("maps crawl priorities to bounded concurrency", () => {
  assert.equal(parsePriority(undefined), "normal");
  assert.equal(parsePriority("urgent"), null);
  assert.equal(priorityConcurrency("low"), 1);
  assert.equal(priorityConcurrency("normal"), 2);
  assert.equal(priorityConcurrency("high"), 3);
  assert.equal(RATE_LIMIT_JOBS, 10);
  assert.equal(RATE_LIMIT_WINDOW_MS, 900_000);
});
