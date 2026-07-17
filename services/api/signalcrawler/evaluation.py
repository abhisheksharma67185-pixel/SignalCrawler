from __future__ import annotations

import argparse
import json
from pathlib import Path

from .detector import TechnologyDetector
from .models import CrawledPage


def evaluate(corpus_path: Path | None = None) -> dict[str, object]:
    path = corpus_path or Path(__file__).with_name("detection_corpus.json")
    cases = json.loads(path.read_text(encoding="utf-8"))
    detector = TechnologyDetector()
    true_positive = false_positive = false_negative = exact = version_checks = version_matches = 0
    failures: list[dict[str, object]] = []
    per_technology: dict[str, dict[str, int]] = {}

    for case in cases:
        page = CrawledPage(
            url=f"https://{case['id']}.test/",
            status_code=200,
            headers=case.get("headers", {}),
            html=case["html"],
            cookies=case.get("cookies", {}),
        )
        detections = {item.technology: item for item in detector.detect(page)}
        predicted, expected = set(detections), set(case["expected"])
        tp, fp, fn = predicted & expected, predicted - expected, expected - predicted
        true_positive += len(tp)
        false_positive += len(fp)
        false_negative += len(fn)
        exact += predicted == expected
        for technology in predicted | expected:
            values = per_technology.setdefault(technology, {"tp": 0, "fp": 0, "fn": 0})
            values["tp"] += technology in tp
            values["fp"] += technology in fp
            values["fn"] += technology in fn
        bad_versions: dict[str, dict[str, str | None]] = {}
        for technology, expected_version in case.get("expected_versions", {}).items():
            version_checks += 1
            actual_version = detections.get(technology).version if technology in detections else None
            version_matches += actual_version == expected_version
            if actual_version != expected_version:
                bad_versions[technology] = {"expected": expected_version, "actual": actual_version}
        if fp or fn or bad_versions:
            failures.append({"case": case["id"], "false_positive": sorted(fp), "false_negative": sorted(fn), "versions": bad_versions})

    precision = true_positive / max(1, true_positive + false_positive)
    recall = true_positive / max(1, true_positive + false_negative)
    f1 = 2 * precision * recall / max(0.000001, precision + recall)
    technology_metrics = {}
    for technology, values in sorted(per_technology.items()):
        tech_precision = values["tp"] / max(1, values["tp"] + values["fp"])
        tech_recall = values["tp"] / max(1, values["tp"] + values["fn"])
        technology_metrics[technology] = {**values, "precision": round(tech_precision, 4), "recall": round(tech_recall, 4)}
    return {
        "corpus": path.name if corpus_path is None else str(path),
        "cases": len(cases),
        "labels": true_positive + false_negative,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "exact_match": round(exact / max(1, len(cases)), 4),
        "version_accuracy": round(version_matches / max(1, version_checks), 4),
        "confusion": {"true_positive": true_positive, "false_positive": false_positive, "false_negative": false_negative},
        "per_technology": technology_metrics,
        "failures": failures,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate detector rules against a labeled regression corpus")
    parser.add_argument("--corpus", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--min-precision", type=float, default=0.95)
    parser.add_argument("--min-recall", type=float, default=0.95)
    args = parser.parse_args()
    report = evaluate(args.corpus)
    rendered = json.dumps(report, indent=2, sort_keys=True) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered, encoding="utf-8")
    print(rendered, end="")
    if report["precision"] < args.min_precision or report["recall"] < args.min_recall:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
