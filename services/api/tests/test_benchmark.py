from signalcrawler.benchmark import run_benchmark


def test_benchmark_reports_scope_and_measured_throughput() -> None:
    report = run_benchmark(pages=20, worker_counts=[1], payload_bytes=512)

    assert report["workload"]["pages"] == 20
    assert "PostgreSQL writes" in report["excludes"]
    assert report["runs"][0]["pages_per_second"] > 0
    assert report["runs"][0]["detections"] > 0
