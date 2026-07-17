from signalcrawler.metrics import MetricsRegistry


def test_prometheus_registry_renders_counters_gauges_and_histograms() -> None:
    registry = MetricsRegistry()
    registry.increment("test_requests_total", "Test requests", {"status": "ok"}, 2)
    registry.set("test_queue_depth", "Queue depth", 4)
    registry.observe("test_latency_seconds", "Latency", 0.2)

    output = registry.render()

    assert 'test_requests_total{status="ok"} 2' in output
    assert "test_queue_depth 4" in output
    assert 'test_latency_seconds_bucket{le="0.25"} 1' in output
    assert "test_latency_seconds_count 1" in output
