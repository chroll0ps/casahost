from __future__ import annotations

"""Offline, per-property Schedule Opportunity recommendation model (M10-R6).

This module deliberately stops at an offline advisory artifact.  It has no
Spring, MQTT, database-write, or execution dependency.  The feature columns
are the frozen ``schedule_opportunity_features_v1`` contract; the additional
target columns are carried only by a research candidate dataset and are never
added to the operational feature artifact.
"""

import hashlib
import json
import math
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Mapping, Sequence

from pydantic import BaseModel, ConfigDict, Field

from casahost_ml.features.contracts import SCHEDULE_FEATURE_VERSION, stable_id


RECOMMENDATION_TYPE = "SCHEDULE_OPPORTUNITY"
TARGET_VERSION = "routine_persistence_v1"
MODEL_VERSION = "per_property_schedule_opportunity_v1"
READINESS_VERSION = "schedule_recommendation_model_readiness_v1"

NUMERIC_FEATURES = (
    "occurrence_count", "distinct_local_days", "circular_time_dispersion_minutes",
    "occurrence_ratio", "days_since_last_occurrence", "recent_occurrence_count",
    "weekday_consistency", "weekend_consistency", "recent_vs_historical_frequency",
    "routine_strength", "observation_window_days",
)
CATEGORICAL_FEATURES = (
    "room_id_pseudo", "device_id_pseudo", "capability", "normalized_action", "normalized_value",
)


class RecommendationContractError(ValueError):
    """Safe, stable error codes for offline callers."""

    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


class ScheduleOpportunityCandidateV1(BaseModel):
    """A candidate plus a future-observation target for offline evaluation."""

    model_config = ConfigDict(extra="forbid")

    candidate_id: str = Field(min_length=1)
    property_id_pseudo: str = Field(min_length=1)
    room_id_pseudo: str | None = None
    device_id_pseudo: str = Field(min_length=1)
    capability: str = Field(min_length=1)
    normalized_action: str = Field(min_length=1)
    normalized_value: str | None = None
    property_timezone: str = Field(min_length=1)
    occurrence_count: int = Field(ge=0)
    distinct_local_days: int = Field(ge=0)
    representative_local_time: str = Field(min_length=1)
    circular_time_dispersion_minutes: float = Field(ge=0)
    occurrence_ratio: float = Field(ge=0, le=1)
    days_since_last_occurrence: int = Field(ge=0)
    recent_occurrence_count: int = Field(ge=0)
    weekday_consistency: float = Field(ge=0, le=1)
    weekend_consistency: float = Field(ge=0, le=1)
    recent_vs_historical_frequency: float = Field(ge=0)
    routine_strength: float = Field(ge=0, le=1)
    observation_window_days: int = Field(ge=1)
    eligibility_state: str = Field(min_length=1)
    observation_window_start: date
    observation_window_end: date
    routine_persistence: bool | None = None
    target_version: str = TARGET_VERSION

    @property
    def feature_version(self) -> str:
        return SCHEDULE_FEATURE_VERSION


class PredictionDecision(str):
    RECOMMEND = "RECOMMEND"
    ABSTAIN = "ABSTAIN"


class ScheduleOpportunityPredictionV1(BaseModel):
    """Offline prediction contract; not an execution command."""

    model_config = ConfigDict(extra="forbid")

    property_id_pseudo: str
    candidate_id: str
    device_id_pseudo: str
    room_id_pseudo: str | None = None
    capability: str
    normalized_action: str
    normalized_value: str | None = None
    representative_local_time: str
    routine_strength: float
    prediction_decision: str
    model_score: float | None = None
    calibrated_probability: float | None = None
    observation_window_start: date
    observation_window_end: date
    explanation_factors: dict[str, Any]
    model_version: str
    feature_version: str
    generated_at: datetime
    abstention_reason: str | None = None


class ScheduleOpportunityPolicyContext(BaseModel):
    """Inputs a later Spring policy layer will supply; R6 never queries them."""

    model_config = ConfigDict(extra="forbid")

    equivalent_schedule_exists: bool = False
    equivalent_recommendation_exists: bool = False
    cooldown_active: bool = False


@dataclass(frozen=True)
class RecommendationReadinessConfig:
    """Conservative research defaults; never silently production-approved."""

    min_candidate_count: int = 6
    min_positive_examples: int = 3
    min_negative_examples: int = 3
    min_distinct_periods: int = 2
    min_holdout_examples: int = 2
    holdout_days: int = 7
    min_precision_for_recommendation: float = 0.70

    def __post_init__(self) -> None:
        if any(value < 1 for value in (
            self.min_candidate_count, self.min_positive_examples,
            self.min_negative_examples, self.min_distinct_periods,
            self.min_holdout_examples, self.holdout_days,
        )):
            raise ValueError("recommendation readiness gates must be positive")
        if not 0 < self.min_precision_for_recommendation <= 1:
            raise ValueError("minimum precision must be in (0, 1]")


@dataclass
class RecommendationFeatureEncoder:
    vocabularies: dict[str, dict[str, int]] = field(default_factory=dict)

    def fit(self, rows: Sequence[Mapping[str, Any]]) -> "RecommendationFeatureEncoder":
        self.vocabularies = {
            name: {value: index + 1 for index, value in enumerate(sorted({
                str(row.get(name)) for row in rows if row.get(name) is not None
            }))}
            for name in CATEGORICAL_FEATURES
        }
        return self

    def transform(self, rows: Sequence[Mapping[str, Any]]) -> list[list[float]]:
        matrix: list[list[float]] = []
        for row in rows:
            values = [0.0 if row.get(name) is None else float(row.get(name)) for name in NUMERIC_FEATURES]
            values.extend(float(self.vocabularies.get(name, {}).get(str(row.get(name)), 0))
                           for name in CATEGORICAL_FEATURES)
            matrix.append(values)
        return matrix

    def to_dict(self) -> dict[str, Any]:
        return {"numeric_features": list(NUMERIC_FEATURES),
                "categorical_features": list(CATEGORICAL_FEATURES),
                "vocabularies": self.vocabularies}

    @classmethod
    def from_dict(cls, payload: Mapping[str, Any]) -> "RecommendationFeatureEncoder":
        return cls(vocabularies={str(key): {str(k): int(v) for k, v in value.items()}
                                 for key, value in payload.get("vocabularies", {}).items()})


def _date_value(row: Mapping[str, Any], name: str) -> date:
    value = row.get(name)
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        return date.fromisoformat(value[:10])
    raise RecommendationContractError("CHRONOLOGICAL_DATE_MISSING")


def _validate_property(rows: Sequence[Mapping[str, Any]], property_id_pseudo: str) -> None:
    if any(str(row.get("property_id_pseudo")) != property_id_pseudo for row in rows):
        raise RecommendationContractError("PROPERTY_SCOPE_MISMATCH")


def assess_recommendation_readiness(
    rows: Sequence[Mapping[str, Any]], *, property_id_pseudo: str | None = None,
    config: RecommendationReadinessConfig | None = None,
) -> dict[str, Any]:
    """Evaluate recommendation-specific gates without training a model."""
    config = config or RecommendationReadinessConfig()
    rows = list(rows)
    if property_id_pseudo is not None:
        _validate_property(rows, property_id_pseudo)
    positive = sum(row.get("routine_persistence") is True for row in rows)
    negative = sum(row.get("routine_persistence") is False for row in rows)
    labeled = positive + negative
    periods: set[date] = set()
    invalid = 0
    for row in rows:
        try:
            periods.add(_date_value(row, "observation_window_end"))
        except RecommendationContractError:
            invalid += 1
        if row.get("routine_persistence") is None:
            invalid += 1
    ordered = sorted(periods)
    if len(ordered) >= 2:
        cutoff = ordered[-1] - timedelta(days=config.holdout_days)
        holdout_count = sum(_date_value(row, "observation_window_end") > cutoff for row in rows if row.get("routine_persistence") is not None)
    else:
        holdout_count = 0
    gates = {
        "candidate_count": "PASS" if len(rows) >= config.min_candidate_count else f"FAIL: {len(rows)}/{config.min_candidate_count}",
        "positive_routine_examples": "PASS" if positive >= config.min_positive_examples else f"FAIL: {positive}/{config.min_positive_examples}",
        "negative_non_persistent_examples": "PASS" if negative >= config.min_negative_examples else f"FAIL: {negative}/{config.min_negative_examples}",
        "distinct_periods": "PASS" if len(periods) >= config.min_distinct_periods else f"FAIL: {len(periods)}/{config.min_distinct_periods}",
        "holdout_examples": "PASS" if holdout_count >= config.min_holdout_examples else f"FAIL: {holdout_count}/{config.min_holdout_examples}",
        "target_completeness": "PASS" if invalid == 0 else f"FAIL: {invalid}",
    }
    ready = all(value == "PASS" for value in gates.values())
    reason = None if ready else (
        "NO_CANDIDATES" if not rows else
        "TARGET_NOT_AVAILABLE" if invalid else "RECOMMENDATION_GATES_NOT_MET"
    )
    return {
        "status": "READY" if ready else "NOT_READY",
        "SCHEDULE_RECOMMENDATION_MODEL_READINESS_V1": "READY" if ready else "NOT_READY",
        "recommendation_type": RECOMMENDATION_TYPE,
        "target": "ROUTINE_PERSISTENCE",
        "target_version": TARGET_VERSION,
        "property_id_pseudo": property_id_pseudo,
        "candidate_count": len(rows),
        "positive_routine_examples": positive,
        "negative_non_persistent_examples": negative,
        "distinct_periods": len(periods),
        "holdout_examples": holdout_count,
        "gates": gates,
        "reason": reason,
        "production_ready": False,
        "config": asdict(config),
    }


def chronological_split_candidates(
    rows: Sequence[Mapping[str, Any]], *, holdout_days: int = 7,
) -> tuple[list[Mapping[str, Any]], list[Mapping[str, Any]]]:
    """Split on whole chronological periods; never randomise candidates."""
    ordered = sorted(rows, key=lambda row: (_date_value(row, "observation_window_end"), str(row.get("candidate_id", ""))))
    if not ordered:
        return [], []
    dates = sorted({_date_value(row, "observation_window_end") for row in ordered})
    cutoff = dates[-1] - timedelta(days=holdout_days)
    train = [row for row in ordered if _date_value(row, "observation_window_end") <= cutoff]
    validation = [row for row in ordered if _date_value(row, "observation_window_end") > cutoff]
    if not train or not validation:
        # Fallback to a whole-period split when the configured window is too
        # large for a small research fixture.  Never split a date in half.
        boundary = max(1, len(dates) - 1)
        train_dates = set(dates[:boundary])
        train = [row for row in ordered if _date_value(row, "observation_window_end") in train_dates]
        validation = [row for row in ordered if _date_value(row, "observation_window_end") not in train_dates]
    return train, validation


def _metrics(actual: Sequence[int], probabilities: Sequence[float], *, threshold: float) -> dict[str, Any]:
    predicted = [1 if float(probability) >= threshold else 0 for probability in probabilities]
    tp = sum(a == 1 and p == 1 for a, p in zip(actual, predicted))
    tn = sum(a == 0 and p == 0 for a, p in zip(actual, predicted))
    fp = sum(a == 0 and p == 1 for a, p in zip(actual, predicted))
    fn = sum(a == 1 and p == 0 for a, p in zip(actual, predicted))
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    try:
        from sklearn.metrics import average_precision_score
        pr_auc: float | str = round(float(average_precision_score(actual, probabilities)), 6)
    except (ImportError, ValueError):
        pr_auc = "NOT_EVALUABLE"
    total = len(actual)
    return {
        "precision": round(precision, 6), "recall": round(recall, 6), "f1": round(f1, 6),
        "pr_auc": pr_auc, "confusion_matrix": [[tn, fp], [fn, tp]],
        "false_positive_count": fp,
        "false_positive_rate": round(fp / (fp + tn), 6) if fp + tn else 0.0,
        "recommendation_coverage": round(sum(predicted) / total, 6) if total else 0.0,
        "abstention_count": sum(probability < threshold for probability in probabilities),
        "abstention_rate": round(sum(probability < threshold for probability in probabilities) / total, 6) if total else 1.0,
        "evaluation_examples": total, "threshold": threshold,
    }


def deterministic_recommendation_baseline(rows: Sequence[Mapping[str, Any]], *, threshold: float = 0.5) -> dict[str, Any]:
    actual = [int(row["routine_persistence"]) for row in rows if row.get("routine_persistence") is not None]
    scores = [float(row.get("routine_strength", 0.0)) for row in rows if row.get("routine_persistence") is not None]
    return _metrics(actual, scores, threshold=threshold) if actual else {
        "status": "NOT_EVALUABLE", "evaluation_examples": 0, "threshold": threshold,
    }


def _select_threshold(actual: Sequence[int], probabilities: Sequence[float], minimum_precision: float) -> tuple[float, dict[str, Any]]:
    candidates = []
    for index in range(10):
        threshold = round(0.50 + index * 0.05, 2)
        metrics = _metrics(actual, probabilities, threshold=threshold)
        candidates.append(metrics)
    eligible = [item for item in candidates if item["precision"] >= minimum_precision and item["recommendation_coverage"] > 0]
    selected = max(eligible or candidates, key=lambda item: (item["precision"], item["recommendation_coverage"], -item["threshold"]))
    return float(selected["threshold"]), {"status": "READY" if eligible else "INSUFFICIENT_EVIDENCE", "selected_threshold": selected["threshold"], "candidates": candidates}


def _comparison(model: Mapping[str, Any], baseline: Mapping[str, Any]) -> str:
    if not isinstance(model.get("precision"), (int, float)) or not isinstance(baseline.get("precision"), (int, float)):
        return "INSUFFICIENT_EVALUATION_DATA"
    if model["precision"] > baseline["precision"] or (
        model["precision"] == baseline["precision"] and model.get("false_positive_count", 0) < baseline.get("false_positive_count", 0)
    ):
        return "MODEL_BETTER"
    if model["precision"] < baseline["precision"]:
        return "BASELINE_BETTER"
    return "NO_MEANINGFUL_IMPROVEMENT"


@dataclass
class PerPropertyScheduleOpportunityModelV1:
    property_id_pseudo: str
    model_version: str = MODEL_VERSION
    feature_version: str = SCHEDULE_FEATURE_VERSION
    target_version: str = TARGET_VERSION
    random_seed: int = 42
    model: Any = None
    encoder: RecommendationFeatureEncoder | None = None
    threshold: float | None = None
    calibration: dict[str, Any] = field(default_factory=lambda: {"status": "NOT_EVALUABLE"})
    training_status: str = "DATA_NOT_READY"
    supported_capabilities: tuple[str, ...] = ()

    def fit(self, rows: Sequence[Mapping[str, Any]], *, config: RecommendationReadinessConfig | None = None) -> dict[str, Any]:
        rows = list(rows)
        _validate_property(rows, self.property_id_pseudo)
        declared_versions = {str(row["feature_version"]) for row in rows if row.get("feature_version") is not None}
        if declared_versions and declared_versions != {self.feature_version}:
            raise RecommendationContractError("FEATURE_VERSION_MISMATCH")
        readiness = assess_recommendation_readiness(rows, property_id_pseudo=self.property_id_pseudo, config=config)
        if readiness["status"] != "READY":
            self.training_status = "DATA_NOT_READY"
            return {"status": "DATA_NOT_READY", "readiness": readiness, "model_created": False}
        train, validation = chronological_split_candidates(rows, holdout_days=(config or RecommendationReadinessConfig()).holdout_days)
        if len({row.get("routine_persistence") for row in train}) < 2 or len({row.get("routine_persistence") for row in validation}) < 2:
            self.training_status = "DATA_NOT_READY"
            return {"status": "DATA_NOT_READY", "reason": "CHRONOLOGICAL_CLASS_SUPPORT_MISSING", "readiness": readiness, "model_created": False}
        try:
            from xgboost import XGBClassifier
        except ImportError as error:
            self.training_status = "FAILED_VALIDATION"
            raise RecommendationContractError("XGBOOST_DEPENDENCY_MISSING") from error
        self.encoder = RecommendationFeatureEncoder().fit(train)
        x_train = self.encoder.transform(train)
        y_train = [int(row["routine_persistence"]) for row in train]
        self.model = XGBClassifier(
            objective="binary:logistic", n_estimators=80, max_depth=3,
            learning_rate=0.05, subsample=1.0, colsample_bytree=1.0,
            eval_metric="logloss", random_state=self.random_seed, n_jobs=1,
            tree_method="hist",
        )
        self.model.fit(x_train, y_train)
        probabilities = [float(item[1]) for item in self.model.predict_proba(self.encoder.transform(validation))]
        actual = [int(row["routine_persistence"]) for row in validation]
        self.threshold, threshold_report = _select_threshold(actual, probabilities, (config or RecommendationReadinessConfig()).min_precision_for_recommendation)
        evaluation = _metrics(actual, probabilities, threshold=self.threshold)
        baseline = deterministic_recommendation_baseline(validation)
        comparison = _comparison(evaluation, baseline)
        self.supported_capabilities = tuple(sorted({str(row["capability"]) for row in rows}))
        self.training_status = "VALIDATED" if comparison == "MODEL_BETTER" else "FAILED_VALIDATION"
        return {
            "status": "TRAINED", "lifecycle_status": self.training_status,
            "readiness": readiness, "evaluation": evaluation,
            "baseline_evaluation": baseline, "baseline_comparison": comparison,
            "threshold_policy": threshold_report,
            "calibration": {"status": "NOT_READY", "reason": "RECOMMENDATION_CALIBRATION_REQUIRES_MORE_HOLDOUT_SUPPORT"},
            "training_examples": len(train), "validation_examples": len(validation),
            "supported_capabilities": list(self.supported_capabilities),
            "model_created": True, "property_isolation": "PASS",
        }

    def predict(self, row: Mapping[str, Any], *, requested_property_id_pseudo: str | None = None,
                equivalent_schedule_exists: bool = False, equivalent_recommendation_exists: bool = False,
                cooldown_active: bool = False, policy: ScheduleOpportunityPolicyContext | None = None,
                feature_version: str = SCHEDULE_FEATURE_VERSION) -> ScheduleOpportunityPredictionV1:
        if requested_property_id_pseudo is not None and requested_property_id_pseudo != self.property_id_pseudo:
            raise RecommendationContractError("PROPERTY_SCOPE_MISMATCH")
        if row.get("property_id_pseudo") != self.property_id_pseudo:
            raise RecommendationContractError("PROPERTY_SCOPE_MISMATCH")
        if feature_version != self.feature_version:
            raise RecommendationContractError("FEATURE_VERSION_MISMATCH")
        generated = datetime.now(timezone.utc)
        candidate_id = str(row.get("candidate_id") or row.get("feature_row_id") or stable_id(self.model_version, row.get("device_id_pseudo"), row.get("representative_local_time")))
        reason = None
        decision = PredictionDecision.ABSTAIN
        score: float | None = None
        calibrated: float | None = None
        if policy is not None:
            equivalent_schedule_exists = policy.equivalent_schedule_exists
            equivalent_recommendation_exists = policy.equivalent_recommendation_exists
            cooldown_active = policy.cooldown_active
        if equivalent_schedule_exists:
            reason = "EXISTING_SCHEDULE"
        elif equivalent_recommendation_exists:
            reason = "DUPLICATE_RECOMMENDATION"
        elif cooldown_active:
            reason = "RECENTLY_DISMISSED"
        elif self.training_status not in {"VALIDATED", "TRAINED"} or self.model is None or self.encoder is None:
            reason = "MODEL_NOT_READY" if self.training_status == "DATA_NOT_READY" else "MODEL_FAILED_VALIDATION"
        elif row.get("eligibility_state") != "ELIGIBLE":
            reason = "INSUFFICIENT_ROUTINE_SUPPORT"
        elif str(row.get("capability", "")) not in self.supported_capabilities:
            reason = "UNSUPPORTED_CAPABILITY"
        else:
            score = float(self.model.predict_proba(self.encoder.transform([row]))[0][1])
            calibrated = score if self.calibration.get("status") == "READY" else None
            if self.threshold is not None and score >= self.threshold:
                decision = PredictionDecision.RECOMMEND
            else:
                reason = "LOW_CONFIDENCE"
        return ScheduleOpportunityPredictionV1(
            property_id_pseudo=self.property_id_pseudo, candidate_id=candidate_id,
            device_id_pseudo=str(row["device_id_pseudo"]), room_id_pseudo=row.get("room_id_pseudo"),
            capability=str(row["capability"]), normalized_action=str(row["normalized_action"]),
            normalized_value=row.get("normalized_value"), representative_local_time=str(row["representative_local_time"]),
            routine_strength=float(row.get("routine_strength", 0.0)), prediction_decision=decision,
            model_score=score, calibrated_probability=calibrated,
            observation_window_start=_date_value(row, "observation_window_start"), observation_window_end=_date_value(row, "observation_window_end"),
            explanation_factors={
                "observed_on_n_days": int(row.get("distinct_local_days", 0)),
                "usually_around_local_time": str(row.get("representative_local_time")),
                "time_dispersion_minutes": float(row.get("circular_time_dispersion_minutes", 0.0)),
                "occurrence_ratio": float(row.get("occurrence_ratio", 0.0)),
                "recent_occurrences": int(row.get("recent_occurrence_count", 0)),
                "routine_persistence": "ROUTINE_PERSISTENCE",
            },
            model_version=self.model_version, feature_version=self.feature_version,
            generated_at=generated, abstention_reason=reason,
        )


def build_explanation_factors(row: Mapping[str, Any]) -> dict[str, Any]:
    """Return only structured, Owner-safe evidence; no internal score text."""
    return {
        "observed_on_n_days": int(row.get("distinct_local_days", 0)),
        "usually_around_local_time": str(row.get("representative_local_time", "")),
        "time_dispersion_minutes": float(row.get("circular_time_dispersion_minutes", 0.0)),
        "occurrence_ratio": float(row.get("occurrence_ratio", 0.0)),
        "recent_occurrences": int(row.get("recent_occurrence_count", 0)),
        "routine_persistence": "ROUTINE_PERSISTENCE",
    }


def candidate_dataset_checksum(rows: Sequence[Mapping[str, Any]]) -> str:
    payload = json.dumps([dict(row) for row in rows], sort_keys=True, default=str, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()
