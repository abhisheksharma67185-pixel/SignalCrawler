import asyncio
from uuid import uuid4

from signalcrawler.config import Settings
from signalcrawler.models import CrawledPage, Detection
from signalcrawler.queue import QueuedJob, ready_score
from signalcrawler.repository import AttemptWork
from signalcrawler.snapshot_store import StoredSnapshot
from signalcrawler.worker import CrawlWorker, retry_delay_seconds


class FakeQueue:
    def __init__(self) -> None:
        self.enqueued = []
        self.next = QueuedJob(str(uuid4()), 60)

    async def dequeue(self, timeout_seconds: int = 5):
        queued, self.next = self.next, None
        return queued

    async def enqueue(self, job_id: str, priority: int, delay_seconds: float = 0):
        self.enqueued.append((job_id, priority, delay_seconds))


class FakeRepository:
    def __init__(self, work: AttemptWork) -> None:
        self.work = work
        self.successes = []
        self.failures = []
        self.heartbeats = []
        self.has_queued = False

    async def claim_job(self, job_id: str, worker_id: str, lease_seconds: int, limit: int):
        return [self.work]

    async def job_has_queued_attempts(self, job_id):
        return self.has_queued

    async def complete_success(self, *args):
        self.successes.append(args)

    async def complete_failure(self, *args):
        self.failures.append(args)
        return args[-1]

    async def heartbeat(self, *args):
        self.heartbeats.append(args)


class FakeCrawler:
    async def crawl(self, url: str, check_robots: bool = True):
        return CrawledPage(url, 200, {"cf-ray": "abc"}, "<html></html>")


class FakeDetector:
    def detect(self, page):
        return [Detection("Cloudflare", 0.7, ())]


class FakeSnapshots:
    async def put(self, attempt_id, job_id, html):
        return StoredSnapshot(f"{job_id}/{attempt_id}.html.gz", 42)


def test_priority_score_orders_priority_before_age() -> None:
    now = 1_700_000_000_000
    assert ready_score(90, now + 60_000) > ready_score(50, now)
    assert ready_score(50, now) > ready_score(50, now + 1)


def test_retry_delay_is_bounded_exponential() -> None:
    assert retry_delay_seconds(0, jitter=0) == 1
    assert retry_delay_seconds(3, jitter=0) == 8
    assert retry_delay_seconds(20, jitter=0) == 300


def test_worker_claims_processes_and_persists_success() -> None:
    job_id = uuid4()
    work = AttemptWork(1, job_id, 2, "https://example.com/", 0, 60, True)
    repository = FakeRepository(work)
    queue = FakeQueue()
    queue.next = QueuedJob(str(job_id), 60)
    worker = CrawlWorker(repository, queue, FakeCrawler(), FakeDetector(), FakeSnapshots(), Settings(), worker_id="worker-test")

    assert asyncio.run(worker.run_once()) is True
    assert len(repository.successes) == 1
    assert repository.successes[0][0] == work
    assert repository.successes[0][2][0].technology == "Cloudflare"


def test_worker_republishes_large_job_for_another_worker() -> None:
    job_id = uuid4()
    work = AttemptWork(1, job_id, 2, "https://example.com/", 0, 60, True)
    repository = FakeRepository(work)
    repository.has_queued = True
    queue = FakeQueue()
    queue.next = QueuedJob(str(job_id), 60)
    worker = CrawlWorker(repository, queue, FakeCrawler(), FakeDetector(), FakeSnapshots(), Settings(), worker_id="worker-test")

    assert asyncio.run(worker.run_once()) is True
    assert queue.enqueued == [(str(job_id), 60, 0)]
