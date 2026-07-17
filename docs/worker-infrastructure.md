# Worker infrastructure

SignalCrawler's local production path is a real multi-process system. PostgreSQL is authoritative; Redis is reconstructable delivery state.

## Components

- **API** commits a job, domains, and queued attempts in one PostgreSQL transaction. It publishes only after commit and supports `Idempotency-Key`.
- **Redis queue** uses a priority-sorted ready set and a time-sorted delayed set. Duplicate publications overwrite the same job member.
- **Crawler workers** atomically claim queued attempts with `FOR UPDATE SKIP LOCKED`, attach a worker ID and lease deadline, crawl concurrently, persist compressed snapshots and explainable detections, and finalize jobs.
- **Scheduler** promotes delayed retries, reclaims expired leases, republishes queued jobs that may have missed publication, and creates jobs for due domains.
- **Migration runner** records each SQL migration in `schema_migrations` and applies it exactly once before the other services start.

## Delivery semantics

Queue delivery is at least once. Processing is effectively once per attempt because the PostgreSQL claim changes `queued` to `running` under a row lock. A duplicate queue message finds no claimable attempts and exits without repeating work.

If API publication fails after commit, scheduler recovery republishes the queued job. If a worker exits after claiming work, the scheduler resets attempts whose lease has expired. Retryable failures create a new attempt row with an incremented retry number and capped exponential backoff; terminal failures remain queryable.

## Running

```bash
docker compose up -d --build
docker compose up -d --scale worker=3
```

Use a different host API port when 8000 is occupied:

```bash
SIGNALCRAWLER_API_PORT=8010 docker compose up -d api
```

Submit and inspect a job:

```bash
curl -X POST http://localhost:8000/v1/crawl-jobs \
  -H 'content-type: application/json' \
  -H 'Idempotency-Key: example-run-1' \
  --data '{"domains":["example.com"],"priority":80,"respect_robots":true}'

curl http://localhost:8000/v1/crawl-jobs/JOB_ID
```

The crawler and scheduler write heartbeats to `worker_heartbeats`. Snapshot files are gzip-compressed in the `snapshots` volume, while hashes, sizes, detection evidence, attempt outcomes, and change events remain relational.

## Scaling and shutdown

Workers are horizontally scalable because claims use row-level locking and skip rows held by peers. `stop_grace_period: 2m` gives in-flight requests time to complete. Work that outlives the grace period is reclaimed after its lease expires.

PostgreSQL and Redis are not published to host ports by default. Only the API is exposed. Production deployments should use managed PostgreSQL/Redis, encrypted connections, secret-managed credentials, persistent object storage, and multiple scheduler replicas protected by advisory leadership or a platform singleton policy.
