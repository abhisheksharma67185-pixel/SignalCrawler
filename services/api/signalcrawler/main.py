from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import FastAPI, Query, status
from pydantic import BaseModel, Field, field_validator

from .urls import normalize_url

app = FastAPI(title="SignalCrawler API", version="0.1.0")


class CrawlRequest(BaseModel):
    domains: list[str] = Field(min_length=1, max_length=10_000)
    priority: int = Field(default=50, ge=1, le=100)
    respect_robots: bool = True

    @field_validator("domains")
    @classmethod
    def normalize_domains(cls, domains: list[str]) -> list[str]:
        return list(dict.fromkeys(normalize_url(domain) for domain in domains))


class CrawlJob(BaseModel):
    id: UUID
    status: str
    accepted_domains: int
    priority: int
    created_at: datetime


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "timestamp": datetime.now(UTC).isoformat()}


@app.get("/metrics", response_class=None)
async def metrics() -> str:
    return "signalcrawler_api_up 1\nsignalcrawler_jobs_accepted_total 0\n"


@app.post("/v1/crawl-jobs", response_model=CrawlJob, status_code=status.HTTP_202_ACCEPTED)
async def create_crawl_job(request: CrawlRequest) -> CrawlJob:
    # The production adapter inserts domains transactionally, then publishes only
    # the committed job ID to Redis. That keeps queue state reconstructable.
    return CrawlJob(
        id=uuid4(),
        status="queued",
        accepted_domains=len(request.domains),
        priority=request.priority,
        created_at=datetime.now(UTC),
    )


@app.get("/v1/domains")
async def list_domains(
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    cursor: str | None = None,
    technology: str | None = None,
) -> dict[str, object]:
    return {"items": [], "next_cursor": None, "limit": limit, "filters": {"technology": technology, "cursor": cursor}}

