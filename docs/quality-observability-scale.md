# Quality, observability, and scale evidence

SignalCrawler treats these as measured properties, not marketing claims. Every result records its workload and exclusions.

## Detection quality

The Python detector loads a versioned JSON catalog containing 27 technologies across CMS, frameworks, analytics, payments, hosting, CDN, web servers, and customer tooling. Rules use case-insensitive regular expressions over HTML, headers, and cookies. Each match retains the exact bounded evidence, confidence weight, category, and optional extracted version.

`detection_corpus.json` is a controlled regression corpus with 24 pages, 30 positive labels, mixed-technology pages, version assertions, plain pages, and adversarial prose that mentions technology names without loading their assets. It protects known behavior; it is not representative of the public web and must not be presented as an external accuracy study.

Run the quality gate:

```bash
cd services/api
python -m signalcrawler.evaluation \
  --min-precision 0.95 \
  --min-recall 0.95 \
  --output ../../benchmarks/results/detection-quality.json
```

A future external benchmark should sample independently labeled live sites, stratify by technology prevalence, and report confidence intervals as well as per-technology precision and recall.

## Observability

The API exposes persisted operational state and process metrics at `/metrics`. Workers expose process metrics on port `9100`; the scheduler uses `9101`. Metric labels are deliberately limited to bounded values such as route templates, status classes, outcomes, error types, and scheduler actions. Raw domains, URLs, job IDs, and worker IDs are excluded to prevent cardinality growth.

The Docker stack includes Prometheus at `http://localhost:9090`. DNS service discovery finds every worker replica. Four initial alert rules cover:

- a ready queue above 1,000 jobs for ten minutes;
- worker heartbeats stale for two minutes;
- a five-minute failure ratio above 10 percent;
- worker p95 attempt latency above ten seconds.

Useful PromQL queries:

```promql
sum by (outcome, error_type) (rate(signalcrawler_attempts_total[5m]))
histogram_quantile(0.95, sum by (le) (rate(signalcrawler_attempt_duration_seconds_bucket[5m])))
signalcrawler_queue_depth
sum by (state) (signalcrawler_workers)
```

## Scale evidence

Large jobs are claimed in bounded batches of 100 attempts. When more attempts remain, the job is republished so another worker can claim a disjoint batch through PostgreSQL `FOR UPDATE SKIP LOCKED`. This fixes the earlier behavior where one worker owned an entire large job.

The reproducible benchmark measures the CPU processing stage: technology detection, gzip snapshot encoding, and SHA-256 hashing. It deliberately excludes network fetch latency, PostgreSQL writes, and Redis queue latency. Run it with:

```bash
PYTHONPATH=services/api python -m signalcrawler.benchmark \
  --pages 10000 \
  --workers 1,2,4,8 \
  --payload-bytes 8192 \
  --output benchmarks/results/latest.json
```

The checked-in result records the timestamp, platform, Python version, logical CPU count, workload, wall time, throughput, scaling factor, and p50/p95/p99 CPU latency. It is valid only for the recorded machine and benchmark scope.

The next scale milestone is a disposable end-to-end environment that measures API admission, Redis queue lag, PostgreSQL write latency, network crawl latency, and recovery while workers are killed. Until that exists, the offline processing result must not be described as crawl throughput.
