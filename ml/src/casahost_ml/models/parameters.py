from __future__ import annotations

"""Independent action-parameter targets for the hierarchical predictor."""

from collections import Counter
from dataclasses import asdict, dataclass
from statistics import median
from typing import Iterable, Mapping, Sequence

from casahost_ml.models.ranker import chronological_split
from casahost_ml.models.taxonomy import (
    ParameterSemantics,
    parameter_semantics,
    parameter_value,
    primary_action_identity,
)


@dataclass(frozen=True)
class ActionParameterReadinessConfig:
    min_training_examples: int = 20
    min_validation_examples: int = 10
    min_distinct_numeric_values: int = 2
    min_distinct_categorical_values: int = 2


def _numeric(value: str | None) -> float | None:
    try:
        return float(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def assess_action_parameter_readiness(
    rows: Iterable[Mapping[str, object]], *, holdout_days: int = 7,
    config: ActionParameterReadinessConfig | None = None,
) -> dict:
    """Assess each parameter capability independently of the action ranker."""
    config = config or ActionParameterReadinessConfig()
    ordered = sorted(rows, key=lambda row: (row["observation_cutoff_utc"], row["feature_row_id"]))
    train, validation = chronological_split(ordered, holdout_days)
    groups = sorted({primary_action_identity(row) for row in ordered
                     if parameter_semantics(str(row.get("target_next_capability") or ""))
                     is not ParameterSemantics.NO_PARAMETER})
    components: dict[str, dict] = {}
    for identity in groups:
        capability = identity.split("|")[2]
        semantics = parameter_semantics(capability)
        all_values = [parameter_value(row) for row in ordered if primary_action_identity(row) == identity]
        train_values = [parameter_value(row) for row in train if primary_action_identity(row) == identity]
        validation_values = [parameter_value(row) for row in validation if primary_action_identity(row) == identity]
        distinct_all = len({value for value in all_values if value is not None})
        if semantics in {ParameterSemantics.ORDINAL_PARAMETER, ParameterSemantics.CONTINUOUS_NUMERIC_PARAMETER}:
            valid_train = [_numeric(value) for value in train_values]
            valid_validation = [_numeric(value) for value in validation_values]
            invalid = sum(value is None for value in valid_train + valid_validation)
            distinct = len({value for value in valid_train if value is not None})
        elif semantics is ParameterSemantics.CATEGORICAL_PARAMETER:
            invalid = sum(value is None for value in train_values + validation_values)
            distinct = len({value for value in train_values if value is not None})
        else:
            invalid = len(all_values)
            distinct = 0
        gates = {
            "training_examples": "PASS" if len(train_values) >= config.min_training_examples else f"FAIL: {len(train_values)}/{config.min_training_examples}",
            "validation_examples": "PASS" if len(validation_values) >= config.min_validation_examples else f"FAIL: {len(validation_values)}/{config.min_validation_examples}",
            "parameter_values": "PASS" if invalid == 0 and all_values else "FAIL: INVALID_OR_MISSING_VALUE",
            "distinct_values": "PASS" if distinct >= (config.min_distinct_categorical_values if semantics is ParameterSemantics.CATEGORICAL_PARAMETER else config.min_distinct_numeric_values) else f"FAIL: {distinct}",
        }
        components[identity] = {
            "capability": capability,
            "parameter_semantics": semantics.value,
            "examples": len(all_values),
            "training_examples": len(train_values),
            "validation_examples": len(validation_values),
            "distinct_values": distinct_all,
            "gates": gates,
            "status": "READY" if all(value == "PASS" for value in gates.values()) else "NOT_READY",
        }
    status = "READY" if components and all(item["status"] == "READY" for item in components.values()) else "NOT_READY"
    if not ordered:
        status = "NOT_READY"
    return {
        "status": status,
        "reason": None if status == "READY" else ("NO_PARAMETER_TARGETS" if not groups else "PARAMETER_GATES_NOT_MET"),
        "taxonomy_version": "next_action_identity_v2",
        "components": components,
        "config": asdict(config),
    }


def evaluate_parameter_baselines(rows: Sequence[Mapping[str, object]], *, holdout_days: int = 7) -> dict:
    """Evaluate deterministic conditional parameter baselines per action."""
    ordered = sorted(rows, key=lambda row: (row["observation_cutoff_utc"], row["feature_row_id"]))
    train, validation = chronological_split(ordered, holdout_days)
    identities = sorted({primary_action_identity(row) for row in ordered
                         if parameter_semantics(str(row.get("target_next_capability") or ""))
                         is not ParameterSemantics.NO_PARAMETER})
    components: dict[str, dict] = {}
    for identity in identities:
        capability = identity.split("|")[2]
        semantics = parameter_semantics(capability)
        training_values = [parameter_value(row) for row in train if primary_action_identity(row) == identity]
        validation_values = [parameter_value(row) for row in validation if primary_action_identity(row) == identity]
        if semantics in {ParameterSemantics.ORDINAL_PARAMETER, ParameterSemantics.CONTINUOUS_NUMERIC_PARAMETER}:
            numeric_train = [value for value in (_numeric(item) for item in training_values) if value is not None]
            numeric_validation = [value for value in (_numeric(item) for item in validation_values) if value is not None]
            prediction = float(median(numeric_train)) if numeric_train else None
            errors = [abs(value - prediction) for value in numeric_validation] if prediction is not None else []
            components[identity] = {
                "parameter_semantics": semantics.value, "baseline": "MEDIAN",
                "prediction": prediction, "validation_examples": len(numeric_validation),
                "mae": round(sum(errors) / len(errors), 6) if errors else "NOT_EVALUABLE",
                "median_absolute_error": round(float(median(errors)), 6) if errors else "NOT_EVALUABLE",
            }
        else:
            counts = Counter(value for value in training_values if value is not None)
            prediction = min(counts, key=lambda item: (-counts[item], item), default=None)
            correct = sum(value == prediction for value in validation_values if value is not None)
            denominator = sum(value is not None for value in validation_values)
            components[identity] = {
                "parameter_semantics": semantics.value, "baseline": "MOST_FREQUENT",
                "prediction": prediction, "validation_examples": denominator,
                "accuracy": round(correct / denominator, 6) if denominator else "NOT_EVALUABLE",
            }
    return {"status": "OK" if components else "NOT_EVALUABLE", "components": components}


class ActionParameterEstimatorV1:
    """Deterministic per-action parameter estimator used when a model is absent.

    Numeric parameters use a training median and categorical parameters use a
    deterministic mode.  The class intentionally abstains until its component
    has a passing readiness report; this is not a replacement for a future
    trained estimator.
    """

    def __init__(self, property_id_pseudo: str, action_identity: str):
        self.property_id_pseudo = property_id_pseudo
        self.action_identity = action_identity
        self.capability = action_identity.split("|")[2]
        self.semantics = parameter_semantics(self.capability)
        self.value: str | None = None
        self.training_status = "DATA_NOT_READY"
        self.readiness: dict | None = None

    def fit(self, rows: Sequence[Mapping[str, object]], *, holdout_days: int = 7,
            config: ActionParameterReadinessConfig | None = None) -> dict:
        if any(row.get("property_id_pseudo") != self.property_id_pseudo for row in rows):
            raise ValueError("PROPERTY_SCOPE_MISMATCH")
        relevant = [row for row in rows if primary_action_identity(row) == self.action_identity]
        self.readiness = assess_action_parameter_readiness(relevant, holdout_days=holdout_days, config=config)
        component = self.readiness.get("components", {}).get(self.action_identity)
        if not component or component.get("status") != "READY":
            self.training_status = "DATA_NOT_READY"
            return {"status": "DATA_NOT_READY", "readiness": self.readiness}
        train, _ = chronological_split(sorted(relevant, key=lambda row: (row["observation_cutoff_utc"], row["feature_row_id"])), holdout_days)
        values = [parameter_value(row) for row in train]
        if self.semantics in {ParameterSemantics.ORDINAL_PARAMETER, ParameterSemantics.CONTINUOUS_NUMERIC_PARAMETER}:
            numeric = [_numeric(value) for value in values]
            numeric = [value for value in numeric if value is not None]
            self.value = str(median(numeric)) if numeric else None
        elif self.semantics is ParameterSemantics.CATEGORICAL_PARAMETER:
            self.value = min(Counter(value for value in values if value is not None),
                             key=lambda item: (-Counter(value for value in values if value is not None)[item], item),
                             default=None)
        self.training_status = "TRAINED" if self.value is not None else "DATA_NOT_READY"
        return {"status": self.training_status, "readiness": self.readiness, "value": self.value}

    def predict(self, rows: Sequence[Mapping[str, object]] | None = None, *,
                property_id_pseudo: str | None = None, action_identity: str | None = None) -> dict | list[dict]:
        if rows is not None:
            return [self.predict(
                property_id_pseudo=str(row.get("property_id_pseudo")),
                action_identity=primary_action_identity(row),
            ) for row in rows]
        if property_id_pseudo is None or action_identity is None:
            raise ValueError("PARAMETER_PREDICTION_SCOPE_REQUIRED")
        if property_id_pseudo != self.property_id_pseudo:
            raise ValueError("PROPERTY_SCOPE_MISMATCH")
        if action_identity != self.action_identity:
            raise ValueError("ACTION_SCOPE_MISMATCH")
        if self.training_status != "TRAINED":
            return {"status": "ABSTAIN", "reason": "PARAMETER_MODEL_NOT_READY", "value": None}
        return {"status": "PREDICT", "reason": None, "value": self.value,
                "parameter_semantics": self.semantics.value}
