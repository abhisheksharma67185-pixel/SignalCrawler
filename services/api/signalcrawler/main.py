from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import UTC, datetime
import time
from typing import Annotated

from fastapi import FastAPI, Header, HTTPException, Query, Request, status
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import text

from .config import get_settings
from .database import create_engine, create_session_factory
from .queue import create_queue
from .metrics import api_metrics
from .repository import Repository
from .urls import normalize_url


class CrawlRequest(BaseModel):
    domains: list[str] = Field(min_length=1, max_length=10_000)
    priority: int = Field(default=50, ge=1, le=100)
    respect_robots: bool = True

    @field_validator("domains")
    @classmethod
    def normalize_domains(cls, domains: list[str]) -> list[str]:
        return list(dict.fromkeys(normalize_url(domain) for domain in domains))


class CrawlJob(BaseModel):
    id: str
    status: str
    accepted_domains: int
    priority: int
    created_at: datetime
    deduplicated: bool


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    engine = create_engine(settings)
    app.state.engine = engine
    app.state.repository = Repository(create_session_factory(engine), settings.recrawl_interval_hours)
    app.state.queue = create_queue(settings)
    try:
        yield
    finally:
        await app.state.queue.close()
        await engine.dispose()


app = FastAPI(title="SignalCrawler API", version="0.2.0", lifespan=lifespan)


@app.middleware("http")
async def instrument_requests(request: Request, call_next):
    started = time.monotonic()
    status_code = 500
    try:
        response = await call_next(request)
        status_code = response.status_code
        return response
    except Exception:
        status_code = 500
        raise
    finally:
        route = request.scope.get("route")
        path = getattr(route, "path", "unmatched")
        labels = {"method": request.method, "route": path, "status": str(status_code)}
        api_metrics.increment("signalcrawler_http_requests_total", "HTTP requests handled by the API", labels)
        api_metrics.observe("signalcrawler_http_request_duration_seconds", "API request duration", time.monotonic() - started, {"method": request.method, "route": path})


@app.get("/health")
async def health(request: Request) -> dict[str, str]:
    async with request.app.state.repository.sessions() as session:
        await session.execute(text("SELECT 1"))
    await request.app.state.queue.redis.ping()
    return {"status": "ok", "timestamp": datetime.now(UTC).isoformat()}


@app.get("/metrics", response_class=PlainTextResponse)
async def metrics(request: Request) -> str:
    counts = await request.app.state.repository.job_counts()
    snapshot = await request.app.state.repository.metrics_snapshot()
    ready_depth, delayed_depth = await request.app.state.queue.redis.zcard(request.app.state.queue.settings.ready_queue), await request.app.state.queue.redis.zcard(request.app.state.queue.settings.delayed_queue)
    lines = [api_metrics.render().rstrip(), "# TYPE signalcrawler_api_up gauge", "signalcrawler_api_up 1"]
    lines.extend(f'signalcrawler_jobs{{status="{name}"}} {count}' for name, count in sorted(counts.items()))
    lines.extend((
        "# TYPE signalcrawler_queue_depth gauge",
        f'signalcrawler_queue_depth{{queue="ready"}} {ready_depth}',
        f'signalcrawler_queue_depth{{queue="delayed"}} {delayed_depth}',
        "# TYPE signalcrawler_attempts_persisted_total counter",
    ))
    lines.extend(f'signalcrawler_attempts_persisted_total{{status="{row["status"]}",error_type="{row["error_type"]}"}} {row["count"]}' for row in snapshot["attempts"])
    duration = snapshot["duration"]
    lines.extend(("# TYPE signalcrawler_attempt_duration_persisted_seconds histogram",))
    for milliseconds, key in ((100, "le_100"), (500, "le_500"), (1000, "le_1000"), (2500, "le_2500"), (5000, "le_5000"), (10000, "le_10000"), (30000, "le_30000")):
        lines.append(f'signalcrawler_attempt_duration_persisted_seconds_bucket{{le="{milliseconds / 1000:g}"}} {duration[key]}')
    lines.extend((
        f'signalcrawler_attempt_duration_persisted_seconds_bucket{{le="+Inf"}} {duration["count"]}',
        f'signalcrawler_attempt_duration_persisted_seconds_count {duration["count"]}',
        f'signalcrawler_attempt_duration_persisted_seconds_sum {duration["sum_ms"] / 1000:g}',
        "# TYPE signalcrawler_workers gauge",
    ))
    lines.extend(f'signalcrawler_workers{{type="{row["worker_type"]}",state="{row["state"]}"}} {row["count"]}' for row in snapshot["workers"])
    lines.extend(("# TYPE signalcrawler_workers_stale gauge", f'signalcrawler_workers_stale {snapshot["stale_workers"]}'))
    return "\n".join(lines) + "\n"


@app.post("/v1/crawl-jobs", response_model=CrawlJob, status_code=status.HTTP_202_ACCEPTED)
async def create_crawl_job(
    payload: CrawlRequest,
    request: Request,
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> CrawlJob:
    try:
        job, created = await request.app.state.repository.create_job(payload.domains, payload.priority, payload.respect_robots, idempotency_key)
        if created:
            await request.app.state.queue.enqueue(str(job.id), job.priority)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    return CrawlJob(id=str(job.id), status=job.status, accepted_domains=job.requested_count, priority=job.priority, created_at=job.created_at, deduplicated=not created)


@app.get("/v1/crawl-jobs/{job_id}")
async def get_crawl_job(job_id: str, request: Request) -> dict[str, object]:
    async with request.app.state.repository.sessions() as session:
        job = (await session.execute(text("""
            SELECT job.id::text, job.status::text, job.priority, job.created_at, job.started_at, job.finished_at,
                   count(attempt.id) AS attempts,
                   count(*) FILTER (WHERE attempt.status = 'succeeded') AS succeeded,
                   count(*) FILTER (WHERE attempt.status = 'failed') AS failed,
                   count(*) FILTER (WHERE attempt.status IN ('queued', 'running')) AS pending
            FROM crawl_jobs AS job
            LEFT JOIN crawl_attempts AS attempt ON attempt.job_id = job.id
            WHERE job.id = CAST(:job_id AS uuid)
            GROUP BY job.id
        """), {"job_id": job_id})).mappings().first()
    if not job:
        raise HTTPException(status_code=404, detail="Crawl job not found")
    return dict(job)


@app.get("/v1/domains")
async def list_domains(
    request: Request,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    cursor: int | None = None,
    technology: str | None = None,
) -> dict[str, object]:
    clauses = ["domain.id > :cursor"] if cursor else ["true"]
    parameters: dict[str, object] = {"cursor": cursor or 0, "limit": limit + 1}
    if technology:
        clauses.append("EXISTS (SELECT 1 FROM technology_detections detection JOIN technologies tech ON tech.id = detection.technology_id WHERE detection.domain_id = domain.id AND detection.is_current AND tech.name = :technology)")
        parameters["technology"] = technology
    async with request.app.state.repository.sessions() as session:
        rows = (await session.execute(text(f"""
            SELECT domain.id, domain.hostname, domain.status, domain.last_crawled_at, domain.next_crawl_at,
                   COALESCE(array_agg(DISTINCT tech.name) FILTER (WHERE detection.is_current), '{{}}') AS technologies
            FROM domains AS domain
            LEFT JOIN technology_detections AS detection ON detection.domain_id = domain.id AND detection.is_current
            LEFT JOIN technologies AS tech ON tech.id = detection.technology_id
            WHERE {' AND '.join(clauses)}
            GROUP BY domain.id
            ORDER BY domain.id
            LIMIT :limit
        """), parameters)).mappings().all()
    has_more = len(rows) > limit
    items = [dict(row) for row in rows[:limit]]
    return {"items": items, "next_cursor": items[-1]["id"] if has_more and items else None}
