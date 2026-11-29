from __future__ import annotations

from dataclasses import dataclass, field
from statistics import median
from typing import Mapping, Sequence

from casahost_ml.models.encoding import DeterministicFeatureEncoder
from casahost_ml.models.ranker import chronological_split


def assess_time_window_readiness(
    rows: Sequence[Mapping[str, object]], *, holdout_days: int = 7,
    min_training_examples: int = 100, min_validation_examples: int = 30,
    min_distinct_local_days: int = 14,
) -> dict:
    """Assess timing data independently of action-class coverage."""
    ordered = sorted(rows, key=lambda row: (row["observation_cutoff_utc"], row["feature_row_id"]))
    if not ordered:
        return {"status": "NOT_READY", "reason": "NO_TIMING_EXAMPLES", "training_examples": 0, "validation_examples": 0}
    train, validation = chronological_split(ordered, holdout_days)
    days = len({row["observation_local_date"] for row in ordered})
    checks = {
        "training_examples": len(train) >= min_training_examples,
        "validation_examples": len(validation) >= min_validation_examples,
        "distinct_local_days": days >= min_distinct_local_days,
    }
    status = "READY" if all(checks.values()) else "NOT_READY"
    return {
        "status": status,
        "reason": None if status == "READY" else "TIMING_GATES_NOT_MET",
        "training_examples": len(train), "validation_examples": len(validation),
        "distinct_local_days": days,
        "gates": {key: "PASS" if value else "FAIL" for key, value in checks.items()},
    }


def timing_baseline(train: Sequence[Mapping[str, object]], validation: Sequence[Mapping[str, object]]) -> list[float]:
    values = [float(row["target_minutes_until_next_action"]) for row in train if row.get("target_minutes_until_next_action") is not None]
    estimate = float(median(values)) if values else None
    return [estimate for _ in validation]


def timing_metrics(actual: Sequence[float], predicted: Sequence[float | None]) -> dict:
    pairs = [(float(a), float(p)) for a, p in zip(actual, predicted) if p is not None]
    if not pairs:
        return {"mae_minutes": "NOT_EVALUABLE", "median_absolute_error_minutes": "NOT_EVALUABLE", "p90_absolute_error_minutes": "NOT_EVALUABLE"}
    errors = sorted(abs(actual_value - predicted_value) for actual_value, predicted_value in pairs)
    p90_index = min(len(errors) - 1, max(0, int(round(0.90 * len(errors))) - 1))
    return {
        "mae_minutes": round(sum(errors) / len(errors), 6),
        "median_absolute_error_minutes": round(float(median(errors)), 6),
        "p90_absolute_error_minutes": round(errors[p90_index], 6),
        "within_15_minutes": round(sum(error <= 15 for error in errors) / len(errors), 6),
        "within_30_minutes": round(sum(error <= 30 for error in errors) / len(errors), 6),
        "within_60_minutes": round(sum(error <= 60 for error in errors) / len(errors), 6),
    }


@dataclass
class PerPropertyTimeWindowEstimatorV1:
    property_id_pseudo: str
    model_version: str = "next_action_time_estimator_v1"
    feature_version: str = "next_action_features_v1"
    random_seed: int = 42
    model: object | None = None
    encoder: DeterministicFeatureEncoder | None = None
    training_status: str = "DATA_NOT_READY"
    baseline_metrics: dict = field(default_factory=dict)
    model_metrics: dict = field(default_factory=dict)

    def fit(self, rows: Sequence[Mapping[str, object]], *, holdout_days: int = 7, minimum_examples: int = 50) -> dict:
        if any(row.get("property_id_pseudo") != self.property_id_pseudo for row in rows):
            raise ValueError("PROPERTY_SCOPE_MISMATCH")
        train, validation = chronological_split(rows, holdout_days)
        if len(train) < minimum_examples or len(validation) < 20:
            self.training_status = "DATA_NOT_READY"
            return {"status": "DATA_NOT_READY", "train_examples": len(train), "validation_examples": len(validation)}
        try:
            from xgboost import XGBRegressor
        except ImportError:
            self.training_status = "ENVIRONMENT_BLOCKED"
            return {"status": "ENVIRONMENT_BLOCKED", "reason": "XGBOOST_NOT_INSTALLED"}
        self.encoder = DeterministicFeatureEncoder().fit(train)
        self.model = XGBRegressor(
            objective="reg:squarederror", n_estimators=80, max_depth=3,
            learning_rate=0.05, subsample=1.0, colsample_bytree=1.0,
            random_state=self.random_seed, n_jobs=1, tree_method="hist",
        )
        self.model.fit(self.encoder.transform(train), [float(row["target_minutes_until_next_action"]) for row in train])
        actual = [float(row["target_minutes_until_next_action"]) for row in validation]
        predicted = self.model.predict(self.encoder.transform(validation)).tolist()
        self.model_metrics = timing_metrics(actual, predicted)
        self.baseline_metrics = timing_metrics(actual, timing_baseline(train, validation))
        self.training_status = "TRAINED"
        model_mae = self.model_metrics.get("mae_minutes")
        baseline_mae = self.baseline_metrics.get("mae_minutes")
        if not isinstance(model_mae, (int, float)) or not isinstance(baseline_mae, (int, float)):
            comparison = "INSUFFICIENT_EVALUATION_DATA"
        elif model_mae < baseline_mae:
            comparison = "MODEL_BETTER"
        elif model_mae > baseline_mae:
            comparison = "BASELINE_BETTER"
        else:
            comparison = "NO_MEANINGFUL_IMPROVEMENT"
        try:
            from importlib.metadata import version
            xgboost_version = version("xgboost")
        except Exception:
            xgboost_version = None
        return {"status": "TRAINED", "model_metrics": self.model_metrics,
                "baseline_metrics": self.baseline_metrics,
                "baseline_comparison": comparison, "xgboost_version": xgboost_version}

    def predict(self, rows: Sequence[Mapping[str, object]]) -> list[float]:
        if self.model is None or self.encoder is None:
            raise ValueError("MODEL_NOT_READY")
        if any(row.get("property_id_pseudo") != self.property_id_pseudo for row in rows):
            raise ValueError("PROPERTY_SCOPE_MISMATCH")
        return [max(0.0, float(value)) for value in self.model.predict(self.encoder.transform(rows)).tolist()]
