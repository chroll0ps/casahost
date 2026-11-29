from __future__ import annotations

"""Strong deterministic baselines for the next-action task."""

from collections import Counter, defaultdict
from datetime import timedelta
from typing import Iterable, Mapping

from casahost_ml.models.readiness import target_identity
from casahost_ml.models.taxonomy import TARGET_TAXONOMY_VERSION


def _ordered(rows: Iterable[Mapping[str, object]]) -> list[Mapping[str, object]]:
    return sorted(rows, key=lambda row: (row["observation_cutoff_utc"], row["feature_row_id"]))


def most_frequent_action(train: list[Mapping[str, object]], validation: list[Mapping[str, object]]) -> list[str]:
    counts = Counter(target_identity(row) for row in train)
    label = min(counts, key=lambda item: (-counts[item], item)) if counts else None
    return [label for _ in validation]


def conditional_recency_frequency(train: list[Mapping[str, object]], validation: list[Mapping[str, object]]) -> list[str | None]:
    """Rank labels by decayed recency plus frequency at each cutoff."""
    output: list[str | None] = []
    labels = sorted({target_identity(row) for row in train})
    for row in validation:
        cutoff = row["observation_cutoff_utc"]
        scores: dict[str, float] = {}
        for label in labels:
            matching = [item for item in train if target_identity(item) == label and item["observation_cutoff_utc"] < cutoff]
            if not matching:
                scores[label] = 0.0
                continue
            last = max(item["observation_cutoff_utc"] for item in matching)
            age_days = max((cutoff - last).total_seconds() / 86400.0, 0.0)
            scores[label] = len(matching) / (1.0 + age_days)
        output.append(min(scores, key=lambda item: (-scores[item], item)) if scores and max(scores.values()) > 0 else None)
    return output


def _metrics(actual: list[str], predicted: list[str | None], labels: list[str]) -> dict:
    if not actual:
        return {"top_1_accuracy": "NOT_EVALUABLE", "coverage": 0.0, "abstention_rate": "NOT_EVALUABLE"}
    covered = [(truth, guess) for truth, guess in zip(actual, predicted) if guess is not None]
    accuracy = sum(truth == guess for truth, guess in covered) / len(actual)
    per_class = {}
    for label in labels:
        tp = sum(truth == label and guess == label for truth, guess in covered)
        fp = sum(truth != label and guess == label for truth, guess in covered)
        fn = sum(truth == label and guess != label for truth, guess in covered)
        precision = tp / (tp + fp) if tp + fp else None
        recall = tp / (tp + fn) if tp + fn else None
        f1 = 2 * precision * recall / (precision + recall) if precision is not None and recall is not None and precision + recall else None
        per_class[label] = {"precision": precision, "recall": recall, "f1": f1}
    defined = [value["f1"] for value in per_class.values() if value["f1"] is not None]
    return {
        "top_1_accuracy": round(accuracy, 6),
        "macro_f1": round(sum(defined) / len(defined), 6) if defined else "NOT_EVALUABLE",
        "per_class": per_class,
        "coverage": round(len(covered) / len(actual), 6),
        "abstention_rate": round(1 - len(covered) / len(actual), 6),
    }


def evaluate_baselines(rows: Iterable[Mapping[str, object]], *, holdout_days: int = 7,
                       supported_labels: set[str] | list[str] | None = None) -> dict:
    ordered = _ordered(rows)
    if not ordered:
        return {"status": "NOT_EVALUABLE", "baselines": {}}
    latest = max(row["observation_local_date"] for row in ordered)
    cutoff = latest - timedelta(days=holdout_days - 1)
    train = [row for row in ordered if row["observation_local_date"] < cutoff]
    validation = [row for row in ordered if row["observation_local_date"] >= cutoff]
    supported = set(supported_labels) if supported_labels is not None else None
    supported_train = [row for row in train if supported is None or target_identity(row) in supported]
    supported_validation = [row for row in validation if supported is None or target_identity(row) in supported]
    actual = [target_identity(row) for row in supported_validation]
    labels = sorted(set(target_identity(row) for row in ordered if supported is None or target_identity(row) in supported))
    unsupported_validation = len(validation) - len(supported_validation)
    return {
        "status": "OK" if train and validation else "NOT_EVALUABLE",
        "target_taxonomy_version": TARGET_TAXONOMY_VERSION,
        "target_identity_definition": "device_id_pseudo|device_type|capability|normalized_action",
        "train_examples": len(train), "validation_examples": len(validation),
        "supported_train_examples": len(supported_train),
        "supported_validation_examples": len(supported_validation),
        "unsupported_validation_examples": unsupported_validation,
        "supported_validation_event_coverage": round(len(supported_validation) / len(validation), 6) if validation else 0.0,
        "open_set_policy": "UNSUPPORTED_ACTION_ABSTAIN" if supported is not None else "NOT_APPLIED",
        "training_window_end_exclusive": cutoff,
        "baselines": {
            "BASELINE_MOST_FREQUENT_ACTION": _metrics(actual, most_frequent_action(supported_train, supported_validation), labels),
            "BASELINE_CONDITIONAL_RECENCY_FREQUENCY": _metrics(actual, conditional_recency_frequency(supported_train, supported_validation), labels),
        },
    }
