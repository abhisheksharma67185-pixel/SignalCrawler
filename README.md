# SignalCrawler

SignalCrawler is a production-oriented web intelligence system: submit domains, crawl with bounded concurrency, retain raw snapshots, extract explainable technology signals, normalize them into PostgreSQL, and compare successive crawls to produce a searchable change feed.

This repository contains a deployed, end-to-end crawler dashboard plus the Python/PostgreSQL service design. The hosted application performs real bounded HTTP crawls, persists attempts and excerpts, stores explainable technology evidence, and derives every displayed metric from its durable database. It intentionally begins empty: no throughput or scale claim in this repository should be read as a benchmark.

## Architecture

```text
React dashboard -> Hosted crawl API -> D1 (live demo system of record)
                -> FastAPI -> PostgreSQL (authoritative jobs and leases)
                           -> Redis priority and delayed queues
                                      |
                               Crawl scheduler
                                      |
                          Async HTTP crawler workers
                                      |
                       Parser -> detector -> ETL -> changes
                                      |
                         compressed snapshot volume
```

The crawler starts with normal HTTP requests. Browser automation belongs behind a measured fallback policy for pages that produce insufficient HTML, not in the default path.

Prometheus scrapes the API, scheduler, and every DNS-discovered worker replica. See [`docs/quality-observability-scale.md`](docs/quality-observability-scale.md) for the quality gate, metric contract, alerts, benchmark method, and claim boundaries.

## Data flow

1. The API normalizes and deduplicates a submitted domain list.
2. PostgreSQL creates an idempotent job before its ID is published to Redis.
3. Workers claim domains, enforce global and per-domain concurrency, check `robots.txt`, and stream bounded HTML responses.
4. Raw responses are compressed and retained so parsing rules can be replayed without recrawling.
5. Rule-based detectors persist confidence and every contributing piece of evidence.
6. ETL updates the current stack transactionally and compares it with the prior completed attempt.
7. Changes become immutable events such as `technology_added`, `technology_removed`, or `hosting_changed`.

## Engineering decisions

**PostgreSQL is the system of record.** The product needs relational filtering, historical change tracking, transactional updates, and explainable evidence. Redis holds only reconstructable queue state, leases, and fast in-flight deduplication.

**Raw and normalized data stay separate.** Detector rules will evolve. Keeping compressed snapshots makes rule replay, incident investigation, and backfills possible without repeatedly touching external sites.

**Detection is evidence-first.** A boolean such as `nextjs=true` is not enough. Every result records the signal type, matched value, description, weight, and aggregate confidence.

**Detection changes have a quality gate.** The Python detector uses a versioned 27-technology catalog and a controlled labeled corpus with positive, negative, mixed, and version-extraction cases. Precision and recall thresholds fail the evaluation command and test suite. The corpus is a regression suite, not a claim about accuracy across the public web.

**Retries depend on error semantics.** Timeouts, DNS failures, 5xx responses, and transient database failures use capped exponential backoff with jitter. Robots exclusions, most 4xx responses, oversized bodies, and invalid content types are terminal. Parser failures retain the snapshot for diagnosis.

**Queue publication follows the database commit.** This prevents a worker from receiving a job that does not exist and makes queue recovery possible from durable rows.

## Database and indexes

The initial schema is in `migrations/0001_initial.sql`. It covers domains, jobs, attempts, pages, snapshots, technologies, detections, evidence, changes, and worker heartbeats.

- `idx_domains_next_crawl` is a partial index over active domains, ordered for the scheduler's due-work query.
- `idx_detections_current_stack` supports technology filters without scanning historical detections.
- `idx_attempts_failures` supports the operations dashboard and incident analysis while excluding successful attempts.
- `idx_changes_domain_time` and `idx_changes_type_time` serve per-company timelines and global change feeds.
- Idempotency and URL deduplication are enforced by uniqueness constraints, not only application checks.

## Reliability model

- Jobs carry a unique idempotency key.
- Attempt uniqueness prevents the same retry number from being recorded twice.
- Workers use leases and heartbeat rows; expired leases are reclaimable.
- Graceful shutdown stops claims, finishes bounded in-flight work, then releases leases.
- Responses are streamed and rejected after the configured byte limit.
- Dead-letter entries preserve the final classified error and attempt history.
- Structured logs should include `job_id`, `domain_id`, `attempt_id`, `worker_id`, `duration_ms`, and `error_type`.

## Local setup

Dashboard:

```bash
npm install
npm run dev
```

Distributed API, PostgreSQL, Redis, migration runner, scheduler, and worker:

```bash
docker compose up -d --build
docker compose up -d --scale worker=3
```

The dashboard runs on `http://localhost:3000`, the API documentation on `http://localhost:8000/docs`, and Prometheus on `http://localhost:9090`.

Run detector and normalization tests from `services/api` after installing the test extra:

```bash
python -m pip install -e '.[test]'
pytest
```

Run the detector quality gate and reproducible 10,000-page CPU pipeline benchmark:

```bash
PYTHONPATH=services/api python -m signalcrawler.evaluation
PYTHONPATH=services/api python -m signalcrawler.benchmark --output benchmarks/results/latest.json
```

## Current scope and known limitations

The hosted version is now a real vertical slice. Submitting up to 20 public domains performs bounded HTTP requests with robots checks, a 12-second timeout, private-target rejection, a 2 MB body limit, content-type validation, metadata extraction, 16 evidence-based rules, durable attempts, current-stack replacement, and before/after change detection. Low, normal, and high priorities use bounded concurrency of one, two, and three requests. A durable, hashed per-user/IP window limits the hosted API to 10 crawl jobs per 15 minutes. The dashboard reads only persisted records; it has no seeded intelligence data.

The interface includes timestamp-backed overview ranges, keyboard search, live notifications, response/change/latency filters, table and signal views, real pagination, JSON export, crawl-attempt inspection, worker activity, browser-local preferences, and an owner profile. JavaScript contract tests cover URL normalization, private-target rejection, priority policy, rate-limit wiring, and the product surface; the Python detector and URL suites remain available under `services/api/tests`.

The hosted deployment uses D1 because that is the deployment platform's managed relational store. The hosted slice still executes jobs within one request and retains only a SHA-256 hash, byte count, content type, and bounded 12 KB excerpt.

The repository's Docker stack now provides the separate production path: transactional API enqueueing, idempotency keys, priority and delayed Redis queues, bounded PostgreSQL `SKIP LOCKED` claims that distribute large jobs across workers, worker leases, expired-lease recovery, retry rows with capped exponential backoff, scheduler recovery, compressed snapshot storage, current-stack replacement, change events, and worker heartbeats. Prometheus collects bounded-cardinality API, queue, attempt, latency, scheduler, and worker metrics and evaluates four initial alerts. It has been exercised end to end with the API, scheduler, worker, Redis, PostgreSQL, and Prometheus running as separate containers. Managed deployment, DNS/hosting enrichment, PostgreSQL dashboard wiring, and a disposable end-to-end load environment remain future work. See [`docs/worker-infrastructure.md`](docs/worker-infrastructure.md) for operation and failure semantics.

No Rust component is included yet. The correct next step is to profile representative crawl replays, establish a reproducible baseline, and move only a demonstrated bottleneck such as signal matching or HTML extraction. Benchmark numbers will be published only after the benchmark harness exists.

## Follow-up note

> Hi MixRank team,
>
> I applied for the generalist software engineer role about a month ago and wanted to share an additional work sample.
>
> I built SignalCrawler, a web intelligence system that uses asynchronous workers to crawl domains, detect technologies, process results through an ETL pipeline, and store historical changes in PostgreSQL. I also added retry classification, URL deduplication, detection evidence, worker health monitoring, and an operations dashboard.
>
> I built it because MixRank's work around web crawling, data infrastructure, and large-scale processing closely matches the kind of engineering I want to grow into.
>
> Project: [GitHub link]  
> Demo: [Demo link]  
> Architecture write-up: [Link]
>
> I would appreciate your consideration if the role is still open.
>
> Best,  
> Abhishek Sharma
