from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

from .models import CrawledPage, Detection, Evidence


@dataclass(frozen=True, slots=True)
class Rule:
    technology: str
    category: str
    kind: str
    pattern: str
    weight: float
    description: str
    version_pattern: str | None = None
    excludes: tuple[str, ...] = ()


def _source(page: CrawledPage, kind: str) -> str:
    if kind == "html":
        return page.html
    if kind == "header":
        return "\n".join(f"{key}: {value}" for key, value in page.headers.items())
    if kind == "cookie":
        return "\n".join(f"{key}={value}" for key, value in page.cookies.items())
    raise ValueError(f"Unsupported rule source: {kind}")


def load_rules(path: Path | None = None) -> tuple[Rule, ...]:
    catalog_path = path or Path(__file__).with_name("technology_rules.json")
    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    rules: list[Rule] = []
    for technology in catalog["technologies"]:
        for item in technology["rules"]:
            rules.append(Rule(
                technology=technology["name"],
                category=technology["category"],
                kind=item["source"],
                pattern=item["pattern"],
                weight=float(item["weight"]),
                description=item["description"],
                version_pattern=item.get("version_pattern"),
                excludes=tuple(item.get("excludes", ())),
            ))
    return tuple(rules)


RULES = load_rules()


class TechnologyDetector:
    def __init__(self, rules: tuple[Rule, ...] = RULES, threshold: float = 0.5) -> None:
        self.rules = rules
        self.threshold = threshold
        self._compiled = tuple((rule, re.compile(rule.pattern, re.IGNORECASE)) for rule in rules)

    def detect(self, page: CrawledPage) -> list[Detection]:
        matches: dict[str, list[Evidence]] = {}
        categories: dict[str, str] = {}
        versions: dict[str, str] = {}
        for rule, pattern in self._compiled:
            source = _source(page, rule.kind)
            if any(re.search(exclude, source, re.IGNORECASE) for exclude in rule.excludes):
                continue
            match = pattern.search(source)
            if not match:
                continue
            value = match.group(0)[:240]
            matches.setdefault(rule.technology, []).append(
                Evidence(rule.kind, value, rule.description, rule.weight)
            )
            categories[rule.technology] = rule.category
            version_pattern = rule.version_pattern or rule.pattern
            version_match = re.search(version_pattern, source, re.IGNORECASE)
            if version_match and "version" in version_match.groupdict():
                versions[rule.technology] = version_match.group("version")

        detections: list[Detection] = []
        for technology, evidence in matches.items():
            remaining_probability = 1.0
            for signal in evidence:
                remaining_probability *= 1.0 - signal.weight
            confidence = round(min(0.99, 1.0 - remaining_probability), 3)
            if confidence >= self.threshold:
                detections.append(Detection(
                    technology=technology,
                    confidence=confidence,
                    evidence=tuple(evidence),
                    category=categories[technology],
                    version=versions.get(technology),
                ))
        return sorted(detections, key=lambda detection: (-detection.confidence, detection.technology))
