from __future__ import annotations

import json
import time
from dataclasses import dataclass

from redis.asyncio import Redis

from .config import Settings, get_settings


PRIORITY_MULTIPLIER = 10_000_000_000_000


def ready_score(priority: int, enqueued_at_ms: int) -> float:
    return float(priority * PRIORITY_MULTIPLIER - enqueued_at_ms)


@dataclass(frozen=True, slots=True)
class QueuedJob:
    job_id: str
    priority: int


class JobQueue:
    def __init__(self, redis: Redis, settings: Settings | None = None) -> None:
        self.redis = redis
        self.settings = settings or get_settings()

    async def enqueue(self, job_id: str, priority: int, delay_seconds: float = 0) -> None:
        if delay_seconds > 0:
            payload = json.dumps({"job_id": job_id, "priority": priority}, separators=(",", ":"))
            await self.redis.zadd(self.settings.delayed_queue, {payload: time.time() + delay_seconds})
            return
        await self.redis.zadd(
            self.settings.ready_queue,
            {job_id: ready_score(priority, int(time.time() * 1000))},
        )

    async def promote_due(self, limit: int = 100) -> int:
        now = time.time()
        payloads = await self.redis.zrangebyscore(self.settings.delayed_queue, 0, now, start=0, num=limit)
        if not payloads:
            return 0
        promoted = 0
        for raw_payload in payloads:
            payload_text = raw_payload.decode() if isinstance(raw_payload, bytes) else raw_payload
            if not await self.redis.zrem(self.settings.delayed_queue, raw_payload):
                continue
            payload = json.loads(payload_text)
            await self.enqueue(payload["job_id"], int(payload["priority"]))
            promoted += 1
        return promoted

    async def dequeue(self, timeout_seconds: int = 5) -> QueuedJob | None:
        await self.promote_due()
        item = await self.redis.bzpopmax(self.settings.ready_queue, timeout=timeout_seconds)
        if not item:
            return None
        _, raw_job_id, score = item
        job_id = raw_job_id.decode() if isinstance(raw_job_id, bytes) else raw_job_id
        priority = max(1, min(100, int((float(score) + int(time.time() * 1000)) // PRIORITY_MULTIPLIER)))
        return QueuedJob(job_id=job_id, priority=priority)

    async def close(self) -> None:
        await self.redis.aclose()


def create_queue(settings: Settings | None = None) -> JobQueue:
    config = settings or get_settings()
    return JobQueue(Redis.from_url(config.redis_url, decode_responses=False), config)
