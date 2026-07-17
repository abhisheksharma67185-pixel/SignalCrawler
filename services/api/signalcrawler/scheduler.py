from __future__ import annotations

import asyncio
import signal
import socket
from contextlib import suppress
from uuid import uuid4

from .config import Settings, get_settings
from .database import create_engine, create_session_factory
from .queue import JobQueue, create_queue
from .metrics import scheduler_metrics, start_metrics_server
from .repository import Repository


class CrawlScheduler:
    def __init__(self, repository: Repository, queue: JobQueue, settings: Settings, scheduler_id: str | None = None) -> None:
        self.repository = repository
        self.queue = queue
        self.settings = settings
        self.scheduler_id = scheduler_id or f"scheduler-{socket.gethostname()}-{uuid4().hex[:8]}"
        self.stopping = asyncio.Event()

    async def run(self) -> None:
        metrics_server = await start_metrics_server(scheduler_metrics, self.settings.scheduler_metrics_port)
        while not self.stopping.is_set():
            await self.tick()
            try:
                await asyncio.wait_for(self.stopping.wait(), timeout=self.settings.scheduler_interval_seconds)
            except TimeoutError:
                pass
        await self.repository.heartbeat(self.scheduler_id, "scheduler", "stopped")
        metrics_server.close()
        await metrics_server.wait_closed()

    async def tick(self) -> dict[str, int]:
        promoted = await self.queue.promote_due()
        reclaimed = await self.repository.reclaim_expired()
        for job_id, priority in reclaimed:
            await self.queue.enqueue(job_id, priority)

        due = await self.repository.due_domains(self.settings.schedule_batch_size)
        scheduled = 0
        if due:
            job, created = await self.repository.create_job(due, priority=50, respect_robots=True, idempotency_key=f"schedule:{uuid4()}")
            if created:
                await self.queue.enqueue(str(job.id), job.priority)
                scheduled = job.requested_count

        recovered = 0
        for job_id, priority in await self.repository.queued_jobs():
            await self.queue.enqueue(job_id, priority)
            recovered += 1
        await self.repository.heartbeat(self.scheduler_id, "scheduler", "idle", {"promoted": promoted, "reclaimed": len(reclaimed), "scheduled": scheduled, "recovered": recovered})
        result = {"promoted": promoted, "reclaimed": len(reclaimed), "scheduled": scheduled, "recovered": recovered}
        for action, count in result.items():
            scheduler_metrics.increment("signalcrawler_scheduler_actions_total", "Scheduler actions", {"action": action}, count)
        return result


async def async_main() -> None:
    settings = get_settings()
    engine = create_engine(settings)
    queue = create_queue(settings)
    repository = Repository(create_session_factory(engine), settings.recrawl_interval_hours)
    scheduler = CrawlScheduler(repository, queue, settings)
    loop = asyncio.get_running_loop()
    for event in (signal.SIGINT, signal.SIGTERM):
        with suppress(NotImplementedError):
            loop.add_signal_handler(event, scheduler.stopping.set)
    try:
        await scheduler.run()
    finally:
        await queue.close()
        await engine.dispose()


def main() -> None:
    asyncio.run(async_main())


if __name__ == "__main__":
    main()
