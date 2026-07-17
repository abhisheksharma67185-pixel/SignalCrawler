import asyncio

from signalcrawler.config import Settings
from signalcrawler.scheduler import CrawlScheduler


class FakeQueue:
    def __init__(self) -> None:
        self.enqueued = []

    async def promote_due(self):
        return 2

    async def enqueue(self, job_id, priority):
        self.enqueued.append((job_id, priority))


class FakeRepository:
    async def reclaim_expired(self):
        return [("reclaimed-job", 70)]

    async def due_domains(self, limit):
        return []

    async def queued_jobs(self):
        return [("recovery-job", 50)]

    async def heartbeat(self, *args):
        return None


def test_scheduler_promotes_reclaims_and_recovers() -> None:
    queue = FakeQueue()
    scheduler = CrawlScheduler(FakeRepository(), queue, Settings(), scheduler_id="scheduler-test")
    result = asyncio.run(scheduler.tick())

    assert result == {"promoted": 2, "reclaimed": 1, "scheduled": 0, "recovered": 1}
    assert queue.enqueued == [("reclaimed-job", 70), ("recovery-job", 50)]
