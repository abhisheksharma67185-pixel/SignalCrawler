from __future__ import annotations

import asyncio
from collections import defaultdict
from dataclasses import dataclass, field
from threading import Lock
from typing import Mapping


HISTOGRAM_BUCKETS = (0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0, 30.0)


def _labels(labels: Mapping[str, str] | None) -> tuple[tuple[str, str], ...]:
    return tuple(sorted((key, str(value)) for key, value in (labels or {}).items()))


def _label_text(labels: tuple[tuple[str, str], ...], extra: tuple[str, str] | None = None) -> str:
    values = labels + ((extra,) if extra else ())
    if not values:
        return ""
    escaped = [f'{key}="{value.replace(chr(92), chr(92) * 2).replace(chr(34), chr(92) + chr(34))}"' for key, value in values]
    return "{" + ",".join(escaped) + "}"


@dataclass
class HistogramValue:
    buckets: dict[float, int] = field(default_factory=lambda: {bound: 0 for bound in HISTOGRAM_BUCKETS})
    count: int = 0
    total: float = 0.0


class MetricsRegistry:
    """Small dependency-free Prometheus registry with bounded label sets."""

    def __init__(self) -> None:
        self._lock = Lock()
        self._counters: dict[str, dict[tuple[tuple[str, str], ...], float]] = defaultdict(dict)
        self._gauges: dict[str, dict[tuple[tuple[str, str], ...], float]] = defaultdict(dict)
        self._histograms: dict[str, dict[tuple[tuple[str, str], ...], HistogramValue]] = defaultdict(dict)
        self._help: dict[str, tuple[str, str]] = {}

    def increment(self, name: str, help_text: str, labels: Mapping[str, str] | None = None, value: float = 1) -> None:
        key = _labels(labels)
        with self._lock:
            self._help[name] = (help_text, "counter")
            self._counters[name][key] = self._counters[name].get(key, 0) + value

    def set(self, name: str, help_text: str, value: float, labels: Mapping[str, str] | None = None) -> None:
        key = _labels(labels)
        with self._lock:
            self._help[name] = (help_text, "gauge")
            self._gauges[name][key] = value

    def observe(self, name: str, help_text: str, value: float, labels: Mapping[str, str] | None = None) -> None:
        key = _labels(labels)
        with self._lock:
            self._help[name] = (help_text, "histogram")
            histogram = self._histograms[name].setdefault(key, HistogramValue())
            histogram.count += 1
            histogram.total += value
            for bound in HISTOGRAM_BUCKETS:
                if value <= bound:
                    histogram.buckets[bound] += 1

    def render(self) -> str:
        lines: list[str] = []
        with self._lock:
            for name in sorted(self._help):
                help_text, metric_type = self._help[name]
                lines.extend((f"# HELP {name} {help_text}", f"# TYPE {name} {metric_type}"))
                if metric_type == "counter":
                    for labels, value in sorted(self._counters[name].items()):
                        lines.append(f"{name}{_label_text(labels)} {value:g}")
                elif metric_type == "gauge":
                    for labels, value in sorted(self._gauges[name].items()):
                        lines.append(f"{name}{_label_text(labels)} {value:g}")
                else:
                    for labels, value in sorted(self._histograms[name].items()):
                        for bound, count in value.buckets.items():
                            lines.append(f'{name}_bucket{_label_text(labels, ("le", str(bound)))} {count}')
                        lines.append(f'{name}_bucket{_label_text(labels, ("le", "+Inf"))} {value.count}')
                        lines.append(f"{name}_count{_label_text(labels)} {value.count}")
                        lines.append(f"{name}_sum{_label_text(labels)} {value.total:g}")
        return "\n".join(lines) + ("\n" if lines else "")


async def start_metrics_server(registry: MetricsRegistry, port: int) -> asyncio.Server:
    async def serve(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            request_line = await reader.readline()
            status = "200 OK" if b" /metrics " in request_line else "404 Not Found"
            body = registry.render() if status.startswith("200") else "not found\n"
            writer.write(
                f"HTTP/1.1 {status}\r\nContent-Type: text/plain; version=0.0.4\r\nContent-Length: {len(body.encode())}\r\nConnection: close\r\n\r\n{body}".encode()
            )
            await writer.drain()
        finally:
            writer.close()
            await writer.wait_closed()

    return await asyncio.start_server(serve, "0.0.0.0", port)


api_metrics = MetricsRegistry()
worker_metrics = MetricsRegistry()
scheduler_metrics = MetricsRegistry()
