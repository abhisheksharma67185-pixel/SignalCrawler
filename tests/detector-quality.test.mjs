import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { detect } from "../lib/crawler.ts";

test("hosted detector passes the shared labeled regression corpus", async () => {
  const corpus = JSON.parse(await readFile(new URL("../services/api/signalcrawler/detection_corpus.json", import.meta.url), "utf8"));

  for (const fixture of corpus) {
    const headers = new Headers(fixture.headers);
    if (fixture.cookies) headers.set("set-cookie", Object.entries(fixture.cookies).map(([key, value]) => `${key}=${value}`).join("; "));
    const detections = detect(fixture.html, headers);

    assert.deepEqual(detections.map(item => item.technology).sort(), [...fixture.expected].sort(), fixture.id);
    for (const [technology, version] of Object.entries(fixture.expected_versions ?? {})) {
      assert.equal(detections.find(item => item.technology === technology)?.version, version, fixture.id);
    }
  }
});
