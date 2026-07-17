import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("ships the SignalCrawler live-data product surface", async () => {
  const [page, layout, hosting] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../.openai/hosting.json", import.meta.url), "utf8"),
  ]);
  assert.match(layout, /SignalCrawler — Web Intelligence Operations/);
  assert.match(page, /Web signal overview/);
  assert.match(page, /Domain explorer/);
  assert.match(page, /Persisted crawl outcomes/);
  assert.match(page, /Recent intelligence changes/);
  assert.match(page, /fetch\("\/api\/crawl"/);
  assert.match(hosting, /"d1": "DB"/);
  assert.doesNotMatch(page, /128,492|2,419,802|4,241 failures/);
});

test("ships interactive intelligence and operations views", async () => {
  const [page, layout, packageJson] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.match(page, /Detection evidence/);
  assert.match(page, /Classified failures/);
  assert.match(page, /Technology inventory/);
  assert.match(page, /view === "technologies"/);
  assert.match(page, /onSelect\(row\.technology\)/);
  assert.match(page, /Historical intelligence/);
  assert.match(page, /view === "changes"/);
  assert.match(page, /fetch\("\/api\/changes"/);
  assert.match(page, /view === "attempts"/);
  assert.match(page, /fetch\("\/api\/attempts"/);
  assert.match(page, /Every persisted request outcome/);
  assert.match(page, /view === "workers"/);
  assert.match(page, /Live workload and health signals/);
  assert.match(page, /crawler-api/);
  assert.match(page, /detector-etl/);
  assert.match(page, /view === "settings"/);
  assert.match(page, /view === "profile"/);
  assert.match(page, /signalcrawler-preferences/);
  assert.match(page, /Save profile/);
  assert.match(page, /notificationsOpen/);
  assert.match(page, /event\.metaKey \|\| event\.ctrlKey/);
  assert.match(page, /advanced-filters/);
  assert.match(page, /displayMode === "signals"/);
  assert.match(page, /rangeHours === 720/);
  assert.match(page, /priority/);
  assert.match(page, /setShowSubmit\(true\)/);
  assert.match(page, /setSelected/);
  assert.match(layout, /SignalCrawler — Web Intelligence Operations/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
});

test("protects crawl submissions with durable limits", async () => {
  const [route, schema, db] = await Promise.all([
    readFile(new URL("../app/api/crawl/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/index.ts", import.meta.url), "utf8"),
  ]);
  assert.match(route, /enforceRateLimit/);
  assert.match(route, /priorityConcurrency/);
  assert.match(route, /status: 429/);
  assert.match(schema, /crawl_rate_limits/);
  assert.match(db, /CREATE TABLE IF NOT EXISTS crawl_rate_limits/);
});
