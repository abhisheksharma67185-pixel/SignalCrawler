from __future__ import annotations

import asyncio
import random
import signal
import socket
import time
from contextlib import suppress
from uuid import uuid4

from .config import Settings, get_settings
from .crawler import AsyncCrawler, CrawlFailure, CrawlerConfig
from .database import create_engine, create_session_factory
from .detector import TechnologyDetector
from .metrics import start_metrics_server, worker_metrics
from .models import ErrorType, should_retry
from .queue import JobQueue, create_queue
from .repository import AttemptWork, Repository
from .snapshot_store import SnapshotStore


def retry_delay_seconds(retry_count: int, jitter: float | None = None) -> float:
    base = min(300.0, 2.0 ** max(0, retry_count))
    return base + (random.uniform(0, base * 0.25) if jitter is None else jitter)


class CrawlWorker:
    def __init__(
        self,
        repository: Repository,
        queue: JobQueue,
        crawler: AsyncCrawler,
        detector: TechnologyDetector,
        snapshots: SnapshotStore,
        settings: Settings,
        worker_id: str | None = None,
    ) -> None:
        self.repository = repository
        self.queue = queue
        self.crawler = crawler
        self.detector = detector
        self.snapshots = snapshots
        self.settings = settings
        self.worker_id = worker_id or f"crawler-{socket.gethostname()}-{uuid4().hex[:8]}"
        self.stopping = asyncio.Event()

    async def run(self) -> None:
        metrics_server = await start_metrics_server(worker_metrics, self.settings.worker_metrics_port)
        heartbeat = asyncio.create_task(self._heartbeat_loop())
        try:
            while not self.stopping.is_set():
                await self.run_once()
        finally:
            heartbeat.cancel()
            with suppress(asyncio.CancelledError):
                await heartbeat
            await self.repository.heartbeat(self.worker_id, "crawler", "stopped")
            metrics_server.close()
            await metrics_server.wait_closed()

    async def run_once(self) -> bool:
        queued = await self.queue.dequeue(timeout_seconds=2)
        if not queued:
            return False
        work_items = await self.repository.claim_job(
            queued.job_id,
            self.worker_id,
            self.settings.lease_seconds,
            self.settings.worker_claim_batch_size,
        )
        if not work_items:
            return True
        if await self.repository.job_has_queued_attempts(work_items[0].job_id):
            await self.queue.enqueue(queued.job_id, queued.priority)
        worker_metrics.set("signalcrawler_worker_inflight", "Attempts currently owned by this worker process", len(work_items))
        await self.repository.heartbeat(self.worker_id, "crawler", "busy", {"job_id": queued.job_id, "attempts": len(work_items)})
        await asyncio.gather(*(self._process(item) for item in work_items))
        worker_metrics.set("signalcrawler_worker_inflight", "Attempts currently owned by this worker process", 0)
        return True

    async def _process(self, work: AttemptWork) -> None:
        started = time.monotonic()
        try:
            page = await self.crawler.crawl(work.target_url, check_robots=work.respect_robots)
            detection_started = time.monotonic()
            detections = self.detector.detect(page)
            worker_metrics.observe("signalcrawler_detection_seconds", "Technology detection duration", time.monotonic() - detection_started)
            snapshot = await self.snapshots.put(work.id, work.job_id, page.html)
            await self.repository.complete_success(work, page, detections, snapshot, int((time.monotonic() - started) * 1000))
            worker_metrics.increment("signalcrawler_attempts_total", "Completed crawl attempts", {"outcome": "succeeded", "error_type": "none"})
            worker_metrics.increment("signalcrawler_detections_total", "Technology detections emitted", value=len(detections))
        except CrawlFailure as error:
            retry = should_retry(error.error_type, work.retry_count + 1)
            await self.repository.complete_failure(work, error.error_type, str(error), int((time.monotonic() - started) * 1000), retry)
            if retry:
                await self.queue.enqueue(str(work.job_id), work.priority, retry_delay_seconds(work.retry_count))
            worker_metrics.increment("signalcrawler_attempts_total", "Completed crawl attempts", {"outcome": "failed", "error_type": error.error_type.value})
        except Exception as error:
            retry = should_retry(ErrorType.PARSER_ERROR, work.retry_count + 1)
            await self.repository.complete_failure(work, ErrorType.PARSER_ERROR, str(error), int((time.monotonic() - started) * 1000), retry)
            if retry:
                await self.queue.enqueue(str(work.job_id), work.priority, retry_delay_seconds(work.retry_count))
            worker_metrics.increment("signalcrawler_attempts_total", "Completed crawl attempts", {"outcome": "failed", "error_type": ErrorType.PARSER_ERROR.value})
        finally:
            worker_metrics.observe("signalcrawler_attempt_duration_seconds", "End-to-end attempt duration", time.monotonic() - started)

    async def _heartbeat_loop(self) -> None:
        while True:
            await self.repository.heartbeat(self.worker_id, "crawler", "idle")
            await asyncio.sleep(self.settings.heartbeat_seconds)


async def async_main() -> None:
    settings = get_settings()
    engine = create_engine(settings)
    queue = create_queue(settings)
    repository = Repository(create_session_factory(engine), settings.recrawl_interval_hours)
    worker = CrawlWorker(
        repository,
        queue,
        AsyncCrawler(CrawlerConfig(concurrency=settings.worker_concurrency)),
        TechnologyDetector(),
        SnapshotStore(settings.snapshot_directory),
        settings,
    )
    loop = asyncio.get_running_loop()
    for event in (signal.SIGINT, signal.SIGTERM):
        with suppress(NotImplementedError):
            loop.add_signal_handler(event, worker.stopping.set)
    try:
        await worker.run()
    finally:
        await queue.close()
        await engine.dispose()


def main() -> None:
    asyncio.run(async_main())


if __name__ == "__main__":
    main()
