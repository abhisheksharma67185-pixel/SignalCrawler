from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from .models import CrawledPage, Detection, Evidence


@dataclass(frozen=True, slots=True)
class Rule:
    technology: str
    kind: str
    needle: str
    weight: float
    description: str
    source: Callable[[CrawledPage], str]


def _html(page: CrawledPage) -> str:
    return page.html.lower()


def _headers(page: CrawledPage) -> str:
    return "\n".join(f"{key}:{value}" for key, value in page.headers.items()).lower()


RULES = (
    Rule("Next.js", "html", "/_next/static/", 0.55, "Found a Next.js static asset", _html),
    Rule("Next.js", "html", "__next_data__", 0.45, "Found the __NEXT_DATA__ payload", _html),
    Rule("Next.js", "header", "x-nextjs-cache", 0.45, "Found the x-nextjs-cache response header", _headers),
    Rule("React", "html", "data-reactroot", 0.60, "Found a React root marker", _html),
    Rule("React", "html", "react-dom", 0.45, "Found a React DOM asset reference", _html),
    Rule("Shopify", "html", "cdn.shopify.com", 0.65, "Found a Shopify CDN asset", _html),
    Rule("Shopify", "header", "x-shopid", 0.45, "Found a Shopify response header", _headers),
    Rule("WordPress", "html", "/wp-content/", 0.65, "Found a wp-content asset path", _html),
    Rule("WordPress", "html", "wp-json", 0.45, "Found a WordPress REST API reference", _html),
    Rule("Cloudflare", "header", "cf-ray", 0.70, "Found the Cloudflare request identifier", _headers),
    Rule("Cloudflare", "header", "cf-cache-status", 0.55, "Found Cloudflare cache metadata", _headers),
    Rule("Google Analytics", "html", "googletagmanager.com/gtag", 0.75, "Found the gtag loader", _html),
    Rule("Stripe", "html", "js.stripe.com", 0.80, "Found Stripe.js", _html),
    Rule("Stripe", "html", "stripe.com/v3", 0.55, "Found a Stripe v3 asset", _html),
    Rule("HubSpot", "html", "js.hs-scripts.com", 0.80, "Found the HubSpot tracking loader", _html),
)


class TechnologyDetector:
    def __init__(self, rules: tuple[Rule, ...] = RULES) -> None:
        self.rules = rules

    def detect(self, page: CrawledPage) -> list[Detection]:
        matches: dict[str, list[Evidence]] = {}
        for rule in self.rules:
            if rule.needle in rule.source(page):
                matches.setdefault(rule.technology, []).append(
                    Evidence(rule.kind, rule.needle, rule.description, rule.weight)
                )

        detections = []
        for technology, evidence in matches.items():
            confidence = 1.0
            for signal in evidence:
                confidence *= 1.0 - signal.weight
            detections.append(
                Detection(technology, round(min(0.99, 1.0 - confidence), 2), tuple(evidence))
            )
        return sorted(detections, key=lambda detection: detection.confidence, reverse=True)

