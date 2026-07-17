from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from urllib.parse import urlsplit
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker

from .models import CrawledPage, Detection, ErrorType
from .snapshot_store import StoredSnapshot
from .urls import normalize_url


@dataclass(frozen=True, slots=True)
class JobRecord:
    id: UUID
    status: str
    requested_count: int
    priority: int
    created_at: datetime


@dataclass(frozen=True, slots=True)
class AttemptWork:
    id: int
    job_id: UUID
    domain_id: int
    target_url: str
    retry_count: int
    priority: int
    respect_robots: bool


class Repository:
    def __init__(self, sessions: async_sessionmaker, recrawl_interval_hours: int = 24) -> None:
        self.sessions = sessions
        self.recrawl_interval_hours = recrawl_interval_hours

    async def create_job(
        self,
        domains: list[str],
        priority: int,
        respect_robots: bool,
        idempotency_key: str | None = None,
    ) -> tuple[JobRecord, bool]:
        key = idempotency_key or str(uuid4())
        normalized = list(dict.fromkeys(normalize_url(domain) for domain in domains))
        async with self.sessions() as session, session.begin():
            existing = (
                await session.execute(
                    text("SELECT id, status::text, priority, created_at, requested_count FROM crawl_jobs WHERE idempotency_key = :key"),
                    {"key": key},
                )
            ).mappings().first()
            if existing:
                return JobRecord(existing["id"], existing["status"], existing["requested_count"], existing["priority"], existing["created_at"]), False

            job_id = uuid4()
            created = (
                await session.execute(
                    text("""
                        INSERT INTO crawl_jobs (id, idempotency_key, status, priority, respect_robots, requested_count)
                        VALUES (:id, :key, 'queued', :priority, :respect_robots, :requested_count)
                        RETURNING id, status::text, priority, created_at, requested_count
                    """),
                    {"id": job_id, "key": key, "priority": priority, "respect_robots": respect_robots, "requested_count": len(normalized)},
                )
            ).mappings().one()
            for target_url in normalized:
                hostname = urlsplit(target_url).hostname
                domain_id = (
                    await session.execute(
                        text("""
                            INSERT INTO domains (hostname, crawl_priority)
                            VALUES (:hostname, :priority)
                            ON CONFLICT (hostname) DO UPDATE
                            SET crawl_priority = GREATEST(domains.crawl_priority, EXCLUDED.crawl_priority)
                            RETURNING id
                        """),
                        {"hostname": hostname, "priority": priority},
                    )
                ).scalar_one()
                await session.execute(
                    text("""
                        INSERT INTO crawl_attempts (domain_id, job_id, status, retry_count, target_url)
                        VALUES (:domain_id, :job_id, 'queued', 0, :target_url)
                    """),
                    {"domain_id": domain_id, "job_id": job_id, "target_url": target_url},
                )
        return JobRecord(created["id"], created["status"], created["requested_count"], created["priority"], created["created_at"]), True

    async def claim_job(
        self, job_id: str, worker_id: str, lease_seconds: int, limit: int = 100
    ) -> list[AttemptWork]:
        lease_expires = datetime.now(UTC) + timedelta(seconds=lease_seconds)
        claimed: list[AttemptWork] = []
        async with self.sessions() as session, session.begin():
            job = (
                await session.execute(
                    text("SELECT id, priority, respect_robots FROM crawl_jobs WHERE id = :job_id FOR UPDATE"),
                    {"job_id": job_id},
                )
            ).mappings().first()
            if not job:
                return []
            rows = (
                await session.execute(
                    text("""
                        SELECT id, domain_id, target_url, retry_count
                        FROM crawl_attempts
                        WHERE job_id = :job_id AND status = 'queued'
                        ORDER BY retry_count, id
                        FOR UPDATE SKIP LOCKED
                        LIMIT :limit
                    """),
                    {"job_id": job_id, "limit": limit},
                )
            ).mappings().all()
            for row in rows:
                updated = (
                    await session.execute(
                        text("""
                            UPDATE crawl_attempts
                            SET status = 'running', worker_id = :worker_id, started_at = now(), lease_expires_at = :lease_expires
                            WHERE id = :id AND status = 'queued'
                            RETURNING id
                        """),
                        {"id": row["id"], "worker_id": worker_id, "lease_expires": lease_expires},
                    )
                ).scalar_one_or_none()
                if updated:
                    claimed.append(AttemptWork(row["id"], job["id"], row["domain_id"], row["target_url"], row["retry_count"], job["priority"], job["respect_robots"]))
            if claimed:
                await session.execute(text("UPDATE crawl_jobs SET status = 'running', started_at = COALESCE(started_at, now()) WHERE id = :job_id"), {"job_id": job_id})
        return claimed

    async def job_has_queued_attempts(self, job_id: UUID) -> bool:
        async with self.sessions() as session:
            return bool((await session.execute(text("""
                SELECT EXISTS(
                    SELECT 1 FROM crawl_attempts
                    WHERE job_id = :job_id AND status = 'queued'
                )
            """), {"job_id": job_id})).scalar_one())

    async def complete_success(
        self,
        work: AttemptWork,
        page: CrawledPage,
        detections: list[Detection],
        snapshot: StoredSnapshot,
        duration_ms: int,
    ) -> None:
        content_hash = hashlib.sha256(page.html.encode("utf-8")).digest()
        next_crawl = datetime.now(UTC) + timedelta(hours=self.recrawl_interval_hours)
        async with self.sessions() as session, session.begin():
            previous = set((await session.execute(text("""
                SELECT technology.name
                FROM technology_detections AS detection
                JOIN technologies AS technology ON technology.id = detection.technology_id
                WHERE detection.domain_id = :domain_id AND detection.is_current
            """), {"domain_id": work.domain_id})).scalars().all())
            page_id = (await session.execute(text("""
                INSERT INTO pages (crawl_attempt_id, normalized_url, content_sha256)
                VALUES (:attempt_id, :url, :content_hash)
                RETURNING id
            """), {"attempt_id": work.id, "url": page.url, "content_hash": content_hash})).scalar_one()
            await session.execute(text("""
                INSERT INTO raw_snapshots (page_id, storage_key, content_encoding, byte_size)
                VALUES (:page_id, :storage_key, :encoding, :byte_size)
            """), {"page_id": page_id, "storage_key": snapshot.key, "encoding": snapshot.encoding, "byte_size": snapshot.byte_size})
            await session.execute(text("UPDATE technology_detections SET is_current = false WHERE domain_id = :domain_id AND is_current"), {"domain_id": work.domain_id})
            current: set[str] = set()
            for detection in detections:
                technology_id = (await session.execute(text("""
                    INSERT INTO technologies (slug, name, category)
                    VALUES (:slug, :name, :category)
                    ON CONFLICT (name) DO UPDATE SET category = EXCLUDED.category
                    RETURNING id
                """), {"slug": detection.technology.lower().replace(".", "-").replace(" ", "-"), "name": detection.technology, "category": detection.category})).scalar_one()
                detection_id = (await session.execute(text("""
                    INSERT INTO technology_detections
                        (domain_id, technology_id, crawl_attempt_id, confidence, version, first_seen_at, last_seen_at, is_current)
                    VALUES (:domain_id, :technology_id, :attempt_id, :confidence, :version, now(), now(), true)
                    RETURNING id
                """), {"domain_id": work.domain_id, "technology_id": technology_id, "attempt_id": work.id, "confidence": detection.confidence, "version": detection.version})).scalar_one()
                for item in detection.evidence:
                    await session.execute(text("""
                        INSERT INTO technology_evidence (detection_id, evidence_type, value, description, weight)
                        VALUES (:detection_id, :kind, :value, :description, :weight)
                    """), {"detection_id": detection_id, "kind": item.kind, "value": item.value, "description": item.description, "weight": item.weight})
                current.add(detection.technology)
            for technology in sorted(current - previous):
                await self._insert_change(session, work, "technology_added", technology)
            for technology in sorted(previous - current):
                await self._insert_change(session, work, "technology_removed", technology)
            await session.execute(text("""
                UPDATE crawl_attempts
                SET status = 'succeeded', http_status = :status, duration_ms = :duration_ms,
                    finished_at = now(), lease_expires_at = NULL, last_error_message = NULL
                WHERE id = :id
            """), {"id": work.id, "status": page.status_code, "duration_ms": duration_ms})
            await session.execute(text("UPDATE domains SET last_crawled_at = now(), next_crawl_at = :next_crawl WHERE id = :domain_id"), {"domain_id": work.domain_id, "next_crawl": next_crawl})
        await self.finalize_job(work.job_id)

    async def _insert_change(self, session, work: AttemptWork, event_type: str, technology: str) -> None:
        technology_id = (await session.execute(text("SELECT id FROM technologies WHERE name = :name"), {"name": technology})).scalar_one_or_none()
        await session.execute(text("""
            INSERT INTO domain_changes (domain_id, crawl_attempt_id, event_type, technology_id, after_value)
            VALUES (:domain_id, :attempt_id, :event_type, :technology_id, CAST(:after_value AS jsonb))
        """), {"domain_id": work.domain_id, "attempt_id": work.id, "event_type": event_type, "technology_id": technology_id, "after_value": json.dumps(technology)})

    async def complete_failure(self, work: AttemptWork, error_type: ErrorType, message: str, duration_ms: int, retry: bool) -> bool:
        async with self.sessions() as session, session.begin():
            await session.execute(text("""
                UPDATE crawl_attempts
                SET status = 'failed', error_type = :error_type, duration_ms = :duration_ms,
                    last_error_message = :message, finished_at = now(), lease_expires_at = NULL
                WHERE id = :id
            """), {"id": work.id, "error_type": error_type.value, "duration_ms": duration_ms, "message": message[:1000]})
            if retry:
                await session.execute(text("""
                    INSERT INTO crawl_attempts (domain_id, job_id, status, retry_count, target_url)
                    VALUES (:domain_id, :job_id, 'queued', :retry_count, :target_url)
                    ON CONFLICT (domain_id, job_id, retry_count) DO NOTHING
                """), {"domain_id": work.domain_id, "job_id": work.job_id, "retry_count": work.retry_count + 1, "target_url": work.target_url})
                await session.execute(text("UPDATE crawl_jobs SET status = 'queued' WHERE id = :job_id"), {"job_id": work.job_id})
        if not retry:
            await self.finalize_job(work.job_id)
        return retry

    async def finalize_job(self, job_id: UUID) -> None:
        async with self.sessions() as session, session.begin():
            counts = (await session.execute(text("""
                SELECT
                    count(*) FILTER (WHERE status IN ('queued', 'running')) AS pending,
                    count(DISTINCT domain_id) AS domains,
                    count(DISTINCT domain_id) FILTER (WHERE status = 'succeeded') AS succeeded_domains
                FROM crawl_attempts WHERE job_id = :job_id
            """), {"job_id": job_id})).mappings().one()
            if counts["pending"]:
                return
            final_status = "succeeded" if counts["domains"] == counts["succeeded_domains"] else "failed"
            await session.execute(text("UPDATE crawl_jobs SET status = CAST(:status AS crawl_status), finished_at = now() WHERE id = :job_id"), {"job_id": job_id, "status": final_status})

    async def heartbeat(self, worker_id: str, worker_type: str, state: str, metadata: dict | None = None) -> None:
        async with self.sessions() as session, session.begin():
            await session.execute(text("""
                INSERT INTO worker_heartbeats (worker_id, worker_type, state, metadata, heartbeat_at)
                VALUES (:worker_id, :worker_type, :state, CAST(:metadata AS jsonb), now())
                ON CONFLICT (worker_id) DO UPDATE
                SET state = EXCLUDED.state, metadata = EXCLUDED.metadata, heartbeat_at = now()
            """), {"worker_id": worker_id, "worker_type": worker_type, "state": state, "metadata": json.dumps(metadata or {})})

    async def reclaim_expired(self) -> list[tuple[str, int]]:
        async with self.sessions() as session, session.begin():
            rows = (await session.execute(text("""
                UPDATE crawl_attempts AS attempt
                SET status = 'queued', worker_id = NULL, started_at = now(), lease_expires_at = NULL,
                    error_type = 'CONNECTION_TIMEOUT', last_error_message = 'Worker lease expired'
                FROM crawl_jobs AS job
                WHERE attempt.job_id = job.id AND attempt.status = 'running' AND attempt.lease_expires_at < now()
                RETURNING attempt.job_id::text AS job_id, job.priority
            """))).mappings().all()
            if rows:
                await session.execute(text("UPDATE crawl_jobs SET status = 'queued' WHERE id = ANY(CAST(:job_ids AS uuid[]))"), {"job_ids": list({row["job_id"] for row in rows})})
        return list({(row["job_id"], row["priority"]) for row in rows})

    async def queued_jobs(self, limit: int = 500) -> list[tuple[str, int]]:
        async with self.sessions() as session:
            rows = (await session.execute(text("""
                SELECT DISTINCT job.id::text AS job_id, job.priority
                FROM crawl_jobs AS job
                JOIN crawl_attempts AS attempt ON attempt.job_id = job.id
                WHERE job.status = 'queued' AND attempt.status = 'queued'
                ORDER BY job.priority DESC
                LIMIT :limit
            """), {"limit": limit})).mappings().all()
        return [(row["job_id"], row["priority"]) for row in rows]

    async def due_domains(self, limit: int) -> list[str]:
        async with self.sessions() as session, session.begin():
            rows = (await session.execute(text("""
                SELECT hostname FROM domains
                WHERE status = 'active' AND next_crawl_at <= now()
                ORDER BY crawl_priority DESC, next_crawl_at
                FOR UPDATE SKIP LOCKED
                LIMIT :limit
            """), {"limit": limit})).scalars().all()
            if rows:
                await session.execute(text("UPDATE domains SET next_crawl_at = now() + interval '15 minutes' WHERE hostname = ANY(CAST(:hostnames AS text[]))"), {"hostnames": rows})
        return [f"https://{hostname}/" for hostname in rows]

    async def job_counts(self) -> dict[str, int]:
        async with self.sessions() as session:
            rows = (await session.execute(text("SELECT status::text, count(*) AS count FROM crawl_jobs GROUP BY status"))).mappings().all()
        return {row["status"]: row["count"] for row in rows}

    async def metrics_snapshot(self) -> dict[str, object]:
        async with self.sessions() as session:
            attempts = (await session.execute(text("""
                SELECT status::text, COALESCE(error_type, 'none') AS error_type, count(*) AS count
                FROM crawl_attempts GROUP BY status, error_type
            """))).mappings().all()
            duration = (await session.execute(text("""
                SELECT count(duration_ms) AS count,
                       COALESCE(sum(duration_ms), 0) AS sum_ms,
                       count(*) FILTER (WHERE duration_ms <= 100) AS le_100,
                       count(*) FILTER (WHERE duration_ms <= 500) AS le_500,
                       count(*) FILTER (WHERE duration_ms <= 1000) AS le_1000,
                       count(*) FILTER (WHERE duration_ms <= 2500) AS le_2500,
                       count(*) FILTER (WHERE duration_ms <= 5000) AS le_5000,
                       count(*) FILTER (WHERE duration_ms <= 10000) AS le_10000,
                       count(*) FILTER (WHERE duration_ms <= 30000) AS le_30000
                FROM crawl_attempts WHERE duration_ms IS NOT NULL
            """))).mappings().one()
            workers = (await session.execute(text("""
                SELECT worker_type, state, count(*) AS count
                FROM worker_heartbeats
                WHERE heartbeat_at >= now() - interval '30 seconds'
                GROUP BY worker_type, state
            """))).mappings().all()
            stale_workers = (await session.execute(text("""
                SELECT count(*) FROM worker_heartbeats
                WHERE heartbeat_at < now() - interval '30 seconds' AND state <> 'stopped'
            """))).scalar_one()
        return {
            "attempts": [dict(row) for row in attempts],
            "duration": dict(duration),
            "workers": [dict(row) for row in workers],
            "stale_workers": stale_workers,
        }
