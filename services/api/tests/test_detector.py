from signalcrawler.detector import TechnologyDetector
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

