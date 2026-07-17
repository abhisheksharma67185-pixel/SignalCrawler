from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import platform
import statistics
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

from .detector import TechnologyDetector
from .models import CrawledPage


MARKERS = (
    '<script id="__NEXT_DATA__"></script><script src="https://js.stripe.com/v3/"></script>',
    '<meta name="generator" content="WordPress 6.6.1"><link href="/wp-content/theme.css">',
    '<script src="https://cdn.shopify.com/app.js"></script>',
    '<script src="https://cdn.segment.com/analytics.js/v1/key/a.js"></script>',
    '<main>Plain synthetic control page</main>',
)


def _quantile(values: list[float], fraction: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int((len(ordered) - 1) * fraction))]


def _process_partition(start: int, count: int, payload_bytes: int) -> dict[str, object]:
    detector = TechnologyDetector()
    filler = "x" * max(0, payload_bytes - 300)
    durations: list[float] = []
    detections = compressed_bytes = 0
    for index in range(start, start + count):
        html = f"<html><body>{MARKERS[index % len(MARKERS)]}{filler}{index}</body></html>"
        page = CrawledPage(f"https://benchmark-{index}.invalid/", 200, {}, html)
        started = time.perf_counter()
        result = detector.detect(page)
        snapshot = gzip.compress(html.encode(), compresslevel=6)
        hashlib.sha256(snapshot).digest()
        durations.append((time.perf_counter() - started) * 1000)
        detections += len(result)
        compressed_bytes += len(snapshot)
    return {"durations_ms": durations, "detections": detections, "compressed_bytes": compressed_bytes}


def run_benchmark(pages: int, worker_counts: list[int], payload_bytes: int) -> dict[str, object]:
    results: list[dict[str, object]] = []
    baseline = 0.0
    for workers in worker_counts:
        partition_size, remainder = divmod(pages, workers)
        partitions = [(sum(partition_size + (offset < remainder) for offset in range(index)), partition_size + (index < remainder)) for index in range(workers)]
        started = time.perf_counter()
        if workers == 1:
            partitions_result = [_process_partition(0, pages, payload_bytes)]
        else:
            with ProcessPoolExecutor(max_workers=workers) as executor:
                futures = [executor.submit(_process_partition, offset, count, payload_bytes) for offset, count in partitions if count]
                partitions_result = [future.result() for future in futures]
        wall_seconds = time.perf_counter() - started
        durations = [value for result in partitions_result for value in result["durations_ms"]]
        throughput = pages / wall_seconds
        if not baseline:
            baseline = throughput
        results.append({
            "workers": workers,
            "pages": pages,
            "wall_seconds": round(wall_seconds, 4),
            "pages_per_second": round(throughput, 2),
            "scaling_vs_one_worker": round(throughput / baseline, 2),
            "page_cpu_latency_ms": {
                "p50": round(statistics.median(durations), 4),
                "p95": round(_quantile(durations, 0.95), 4),
                "p99": round(_quantile(durations, 0.99), 4),
            },
            "detections": sum(result["detections"] for result in partitions_result),
            "compressed_megabytes": round(sum(result["compressed_bytes"] for result in partitions_result) / 1_000_000, 3),
        })
    return {
        "benchmark_version": 1,
        "generated_at": datetime.now(UTC).isoformat(),
        "scope": "offline detector + gzip snapshot + SHA-256 pipeline",
        "excludes": ["network fetch latency", "PostgreSQL writes", "Redis queue latency"],
        "workload": {"pages": pages, "uncompressed_bytes_per_page": payload_bytes, "technology_mix": len(MARKERS)},
        "machine": {"platform": platform.platform(), "python": sys.version.split()[0], "logical_cpus": os.cpu_count()},
        "runs": results,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run a reproducible SignalCrawler processing benchmark")
    parser.add_argument("--pages", type=int, default=10_000)
    parser.add_argument("--workers", default="1,2,4,8")
    parser.add_argument("--payload-bytes", type=int, default=8192)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    worker_counts = sorted({int(value) for value in args.workers.split(",") if int(value) > 0})
    if args.pages < 1 or args.payload_bytes < 512 or not worker_counts:
        parser.error("pages must be positive, payload-bytes >= 512, and workers non-empty")
    report = run_benchmark(args.pages, worker_counts, args.payload_bytes)
    rendered = json.dumps(report, indent=2, sort_keys=True) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered, encoding="utf-8")
    print(rendered, end="")


if __name__ == "__main__":
    main()
