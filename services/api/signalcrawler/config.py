from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="SIGNALCRAWLER_", case_sensitive=False)

    database_url: str = "postgresql+asyncpg://signalcrawler:signalcrawler@postgres:5432/signalcrawler"
    redis_url: str = "redis://redis:6379/0"
    ready_queue: str = "signalcrawler:jobs:ready"
    delayed_queue: str = "signalcrawler:jobs:delayed"
    worker_concurrency: int = 20
    worker_claim_batch_size: int = 100
    worker_metrics_port: int = 9100
    lease_seconds: int = 90
    heartbeat_seconds: int = 10
    scheduler_interval_seconds: int = 5
    scheduler_metrics_port: int = 9101
    schedule_batch_size: int = 100
    recrawl_interval_hours: int = 24
    snapshot_directory: str = "/data/snapshots"


@lru_cache
def get_settings() -> Settings:
    return Settings()
