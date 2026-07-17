from signalcrawler.detector import TechnologyDetector
from signalcrawler.evaluation import evaluate
from signalcrawler.models import CrawledPage


def test_detector_preserves_explainable_evidence() -> None:
    page = CrawledPage(
        url="https://example.com/",
        status_code=200,
        headers={"cf-ray": "abc123", "x-nextjs-cache": "HIT"},
        html='<script id="__NEXT_DATA__"></script><script src="https://js.stripe.com/v3"></script>',
    )

    detections = {item.technology: item for item in TechnologyDetector().detect(page)}

    assert {"Next.js", "Stripe", "Cloudflare"} <= detections.keys()
    assert detections["Next.js"].confidence >= 0.69
    assert any(item.kind == "header" for item in detections["Cloudflare"].evidence)


def test_detector_extracts_versions_and_categories() -> None:
    page = CrawledPage(
        url="https://example.com/",
        status_code=200,
        headers={"server": "nginx/1.27.1"},
        html='<meta name="generator" content="WordPress 6.6.1"><link href="/wp-content/a.css">',
    )
    detections = {item.technology: item for item in TechnologyDetector().detect(page)}

    assert detections["nginx"].version == "1.27.1"
    assert detections["WordPress"].version == "6.6.1"
    assert detections["WordPress"].category == "CMS"


def test_labeled_corpus_meets_quality_gate() -> None:
    report = evaluate()

    assert report["precision"] >= 0.95
    assert report["recall"] >= 0.95
    assert report["version_accuracy"] == 1.0
