from __future__ import annotations

import asyncio
import gzip
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID


@dataclass(frozen=True, slots=True)
class StoredSnapshot:
    key: str
    byte_size: int
    encoding: str = "gzip"


class SnapshotStore:
    def __init__(self, directory: str) -> None:
        self.directory = Path(directory)

    async def put(self, attempt_id: int, job_id: UUID, html: str) -> StoredSnapshot:
        key = f"{job_id}/{attempt_id}.html.gz"
        path = self.directory / key
        payload = html.encode("utf-8")

        def write() -> int:
            path.parent.mkdir(parents=True, exist_ok=True)
            temporary = path.with_suffix(".tmp")
            with gzip.open(temporary, "wb", compresslevel=6) as handle:
                handle.write(payload)
            temporary.replace(path)
            return path.stat().st_size

        byte_size = await asyncio.to_thread(write)
        return StoredSnapshot(key=key, byte_size=byte_size)
