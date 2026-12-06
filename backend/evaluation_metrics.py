"""Interval annotations and multilabel evaluation on timestamped samples."""
import csv
import io
import math
from dataclasses import dataclass

LABELS = ("normal", "eye_closure", "mouth_opening", "head_deviation", "phone_presence")


@dataclass(frozen=True)
class Annotation:
    start: float
    end: float
    label: str


def parse_annotations(content: str) -> list[Annotation]:
    if not content.strip():
        return []
    rows = csv.DictReader(io.StringIO(content.lstrip("\ufeff"), newline=""))
    if rows.fieldnames != ["start_sec", "end_sec", "label"]:
        raise ValueError("Expected CSV header: start_sec,end_sec,label")
    intervals = []
    for number, row in enumerate(rows, 2):
        if len(intervals) >= 2000 or None in row:
            raise ValueError(f"Invalid annotation row {number}, or more than 2,000 intervals.")
        try:
            start, end = float(row["start_sec"]), float(row["end_sec"])
            label = row["label"].strip().lower()
        except (TypeError, ValueError, AttributeError) as error:
            raise ValueError(f"Invalid annotation row {number}.") from error
        if not (math.isfinite(start) and math.isfinite(end) and 0 <= start < end) or label not in LABELS:
            raise ValueError(f"Invalid times or label on annotation row {number}.")
        intervals.append(Annotation(start, end, label))

    ordered = sorted(intervals, key=lambda item: item.start)
    normal_end = unsafe_end = -1.0
    for item in ordered:
        if item.label == "normal":
            if item.start < unsafe_end:
                raise ValueError("Normal intervals cannot overlap unsafe labels.")
            normal_end = max(normal_end, item.end)
        else:
            if item.start < normal_end:
                raise ValueError("Unsafe labels cannot overlap normal intervals.")
            unsafe_end = max(unsafe_end, item.end)
    return ordered


def divide(numerator: int, denominator: int):
    return round(numerator / denominator, 6) if denominator else None


def score_counts(counts: dict[str, int]):
    tp, tn, fp, fn = (counts[key] for key in ("tp", "tn", "fp", "fn"))
    return {**counts, "samples": tp + tn + fp + fn, "accuracy": divide(tp + tn, tp + tn + fp + fn),
            "precision": divide(tp, tp + fp), "recall": divide(tp, tp + fn),
            "f1": divide(2 * tp, 2 * tp + fp + fn), "false_positive_rate": divide(fp, fp + tn)}


def evaluate_predictions(samples, annotations: list[Annotation]):
    by_label = {label: dict(tp=0, tn=0, fp=0, fn=0) for label in LABELS}
    covered = comparable = exact = 0
    for sample in samples:
        timestamp = sample["time_sec"]
        truth = {item.label for item in annotations if item.start <= timestamp < item.end}
        if not truth:
            continue
        covered += 1
        observed = sample["predictions"]
        if all(observed[label] is not None for label in LABELS):
            comparable += 1
            exact += truth == {label for label in LABELS if observed[label]}
        for label, counts in by_label.items():
            predicted = observed[label]
            if predicted is not None:
                positive = label in truth
                counts["tp" if positive and predicted else "fn" if positive else "fp" if predicted else "tn"] += 1
    micro = {key: sum(counts[key] for counts in by_label.values()) for key in ("tp", "tn", "fp", "fn")}
    return {"status": "evaluated" if sum(micro.values()) else "not_evaluated",
            "sampled_frames": len(samples), "labelled_frames": covered, "fully_comparable_frames": comparable,
            "exact_match_accuracy": divide(exact, comparable), "micro": score_counts(micro),
            "categories": {label: score_counts(counts) for label, counts in by_label.items()}}
