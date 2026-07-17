import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the SignalCrawler product surface", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>SignalCrawler/);
  assert.match(html, /Web signal overview/);
  assert.match(html, /Domain explorer/);
  assert.match(html, /Crawl throughput/);
  assert.match(html, /Pipeline health/);
  assert.match(html, /Recent intelligence changes/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|react-loading-skeleton/);
});

test("ships interactive intelligence and operations views", async () => {
  const [page, layout, packageJson] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.match(page, /Detection evidence/);
  assert.match(page, /Retry policy activity/);
  assert.match(page, /setShowSubmit\(true\)/);
  assert.match(page, /setSelected/);
  assert.match(layout, /SignalCrawler — Web Intelligence Operations/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
});
