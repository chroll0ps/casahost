from __future__ import annotations

"""Dedicated readiness policy for the next-action prediction problem."""

from collections import Counter
from dataclasses import asdict, dataclass
from datetime import date, timedelta
from typing import Iterable, Mapping

from casahost_ml.models.taxonomy import (
    TARGET_TAXONOMY_VERSION,
    legacy_flat_target_identity,
    primary_action_identity,
    taxonomy_dimension_report,
)


@dataclass(frozen=True)
class NextActionReadinessConfig:
    """Conservative V1 gates; distinct from Schedule recommendation gates."""

    min_training_examples: int = 100
    min_validation_examples: int = 30
    min_distinct_local_days: int = 14
    min_target_classes: int = 3
    min_train_support_per_class: int = 5
    min_validation_support_per_class: int = 1
    holdout_days: int = 7
    min_holdout_target_coverage: float = 0.50
    readiness_policy_version: str = "NEXT_ACTION_MODEL_READINESS_V1_OPEN_SET"

    def __post_init__(self) -> None:
        if any(value < 1 for value in (
            self.min_training_examples, self.min_validation_examples,
            self.min_distinct_local_days, self.min_target_classes,
            self.min_train_support_per_class, self.min_validation_support_per_class,
            self.holdout_days,
        )):
            raise ValueError("next-action readiness counts must be positive")
        if not 0 < self.min_holdout_target_coverage <= 1:
            raise ValueError("holdout target coverage must be in (0, 1]")


def target_identity(row: Mapping[str, object]) -> str:
    """R5.1 primary action identity (parameter value is a separate target)."""
    return primary_action_identity(row)


def _ordered(rows: Iterable[Mapping[str, object]]) -> list[Mapping[str, object]]:
    return sorted(rows, key=lambda row: (row["observation_cutoff_utc"], row["feature_row_id"]))


def assess_next_action_readiness(
    rows: Iterable[Mapping[str, object]],
    *,
    config: NextActionReadinessConfig | None = None,
) -> dict:
    """Return explicit PASS/FAIL/NOT_EVALUABLE gates without training."""
    config = config or NextActionReadinessConfig()
    ordered = _ordered(rows)
    if not ordered:
        return {
            "status": "NOT_EVALUABLE",
            "reason": "NO_TRAINING_EXAMPLES",
            "gates": {"all": "NOT_EVALUABLE"},
            "training_examples": 0,
            "validation_examples": 0,
            "target_classes": 0,
            "total_primary_classes": 0,
            "supported_primary_classes": 0,
            "unsupported_primary_classes": 0,
            "supported_class_fraction": 0.0,
            "supported_training_event_count": 0,
            "supported_validation_event_count": 0,
            "supported_training_event_coverage": 0.0,
            "supported_validation_event_coverage": 0.0,
            "unsupported_validation_event_count": 0,
            "supported_action_domain": [],
            "unsupported_target_classes": [],
            "per_class_support": {"training": {}, "validation": {}},
            "action_class_status": {},
            "config": asdict(config),
            "target_taxonomy_version": TARGET_TAXONOMY_VERSION,
            "target_identity_definition": "device_id_pseudo|device_type|capability|normalized_action",
            "readiness_policy_version": config.readiness_policy_version,
        }
    dates = {row["observation_local_date"] for row in ordered}
    latest = max(dates)
    cutoff = latest - timedelta(days=config.holdout_days - 1)
    train = [row for row in ordered if row["observation_local_date"] < cutoff]
    validation = [row for row in ordered if row["observation_local_date"] >= cutoff]
    train_counts = Counter(target_identity(row) for row in train)
    validation_counts = Counter(target_identity(row) for row in validation)
    classes = sorted({target_identity(row) for row in ordered})
    unsupported = sorted(
        label for label in classes
        if train_counts.get(label, 0) < config.min_train_support_per_class
        or validation_counts.get(label, 0) < config.min_validation_support_per_class
    )
    supported = sorted(label for label in classes if label not in unsupported)
    coverage = len(set(validation_counts) & set(train_counts)) / len(classes) if classes else 0.0
    supported_train_events = sum(train_counts.get(label, 0) for label in supported)
    supported_validation_events = sum(validation_counts.get(label, 0) for label in supported)
    supported_training_coverage = supported_train_events / len(train) if train else 0.0
    supported_validation_coverage = supported_validation_events / len(validation) if validation else 0.0
    required_fields = (
        "observation_cutoff_utc", "observation_local_date", "local_hour",
        "target_next_device_id_pseudo", "target_next_capability",
        "target_next_normalized_action", "target_minutes_until_next_action",
    )
    incomplete = sum(1 for row in ordered if any(row.get(field) is None for field in required_fields))
    gates = {
        "training_examples": "PASS" if len(train) >= config.min_training_examples else f"FAIL: {len(train)}/{config.min_training_examples}",
        "validation_examples": "PASS" if len(validation) >= config.min_validation_examples else f"FAIL: {len(validation)}/{config.min_validation_examples}",
        "distinct_local_days": "PASS" if len(dates) >= config.min_distinct_local_days else f"FAIL: {len(dates)}/{config.min_distinct_local_days}",
        "target_classes": "PASS" if len(supported) >= config.min_target_classes else f"FAIL: {len(supported)}/{config.min_target_classes} supported",
        "chronological_order": "PASS" if all(train_row["observation_cutoff_utc"] < validation_row["observation_cutoff_utc"] for train_row in train[-1:] for validation_row in validation[:1]) else "FAIL",
        "holdout_target_coverage": "PASS" if coverage >= config.min_holdout_target_coverage else f"FAIL: {coverage:.3f}/{config.min_holdout_target_coverage:.3f}",
        "supported_training_event_coverage": "PASS" if supported_training_coverage >= config.min_holdout_target_coverage else f"FAIL: {supported_training_coverage:.3f}/{config.min_holdout_target_coverage:.3f}",
        "supported_validation_event_coverage": "PASS" if supported_validation_coverage >= config.min_holdout_target_coverage else f"FAIL: {supported_validation_coverage:.3f}/{config.min_holdout_target_coverage:.3f}",
        "feature_completeness": "PASS" if incomplete == 0 else f"FAIL: {incomplete} incomplete rows",
        "per_class_support": "PASS" if supported else "FAIL: NO_SUPPORTED_TARGET_CLASS",
    }
    status = "PASS" if all(value == "PASS" for value in gates.values()) else "FAIL"
    dimension_report = taxonomy_dimension_report(list(ordered))
    all_support = Counter(target_identity(row) for row in ordered)
    action_class_status = {
        label: {
            "status": "SUPPORTED_ACTION_CLASS" if label not in unsupported else "UNSUPPORTED_ACTION_CLASS",
            "total_support": all_support[label],
            "training_support": train_counts.get(label, 0),
            "validation_support": validation_counts.get(label, 0),
        }
        for label in classes
    }
    return {
        "status": status,
        "reason": None if status == "PASS" else "READINESS_GATES_NOT_MET",
        "gates": gates,
        "training_examples": len(train),
        "validation_examples": len(validation),
        "distinct_local_days": len(dates),
        "target_classes": len(classes),
        "chronological_training_window": {
            "start": min((row["observation_cutoff_utc"] for row in train), default=None),
            "end": max((row["observation_cutoff_utc"] for row in train), default=None),
        },
        "chronological_validation_window": {
            "start": min((row["observation_cutoff_utc"] for row in validation), default=None),
            "end": max((row["observation_cutoff_utc"] for row in validation), default=None),
        },
        "per_class_support": {
            "all": dict(sorted(Counter(target_identity(row) for row in ordered).items())),
            "training": dict(sorted(train_counts.items())),
            "validation": dict(sorted(validation_counts.items())),
        },
        "unsupported_target_classes": unsupported,
        "supported_action_domain": supported,
        "total_primary_classes": len(classes),
        "supported_primary_classes": len(supported),
        "unsupported_primary_classes": len(unsupported),
        "supported_class_fraction": round(len(supported) / len(classes), 6) if classes else 0.0,
        "supported_training_event_count": supported_train_events,
        "supported_validation_event_count": supported_validation_events,
        "supported_training_event_coverage": round(supported_training_coverage, 6),
        "supported_validation_event_coverage": round(supported_validation_coverage, 6),
        "unsupported_validation_event_count": len(validation) - supported_validation_events,
        "open_set_abstention_policy": {
            "unsupported_classes": unsupported,
            "reason": "UNSUPPORTED_ACTION",
            "training_domain": "SUPPORTED_ACTION_DOMAIN_V1",
        },
        "action_class_status": action_class_status,
        "holdout_target_coverage": round(coverage, 6),
        "feature_completeness_missing_rows": incomplete,
        "target_taxonomy_version": TARGET_TAXONOMY_VERSION,
        "target_identity_definition": "device_id_pseudo|device_type|capability|normalized_action",
        "target_dimension_report": dimension_report,
        "legacy_r5_flat_target_classes": len({legacy_flat_target_identity(row) for row in ordered}),
        "config": asdict(config),
        "readiness_policy_version": config.readiness_policy_version,
    }
