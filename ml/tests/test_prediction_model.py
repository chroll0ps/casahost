from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest

from casahost_ml.models.baselines import evaluate_baselines
from casahost_ml.models.contracts import NextActionPredictionV1, PredictionDecision
from casahost_ml.models.ranker import NextActionRankerV1, choose_abstention_threshold, chronological_split
from casahost_ml.models.readiness import NextActionReadinessConfig, assess_next_action_readiness, target_identity
from casahost_ml.models.timing import timing_metrics


def row(index: int, day: int, target: str = "a") -> dict:
    cutoff = datetime(2026, 1, day, 18, index % 30, tzinfo=timezone.utc)
    return {
        "feature_row_id": f"f-{index}", "property_id_pseudo": "pro-a", "room_id_pseudo": None,
        "observation_cutoff_utc": cutoff, "observation_local_date": cutoff.date(),
        "local_hour": 18, "hour_sin": 0.0, "hour_cos": 1.0, "day_of_week": cutoff.isoweekday(),
        "dow_sin": 0.0, "dow_cos": 1.0, "is_weekend": False,
        "minutes_since_previous_action": 10.0, "minutes_since_same_action": 20.0,
        "same_action_count_1d": 1, "same_action_count_7d": 2, "same_action_count_30d": 3,
        "device_action_count_1d": 1, "device_action_count_7d": 2,
        "distinct_days_same_action_7d": 2, "distinct_days_same_action_30d": 3,
        "recent_same_action_frequency": 0.2, "same_action_recency_minutes": 20.0,
        "same_device_recency_minutes": 20.0, "previous_device_id_pseudo": "dev-a",
        "previous_device_type": "LIGHT", "previous_capability": "TURN_ON",
        "previous_normalized_action": "ON", "previous_normalized_value": None,
        "target_next_device_id_pseudo": target, "target_next_device_type": "LIGHT",
        "target_next_capability": "TURN_ON", "target_next_normalized_action": "ON",
        "target_next_normalized_value": None, "target_minutes_until_next_action": 15.0,
    }


def test_readiness_is_separate_from_schedule_readiness_and_fails_closed() -> None:
    result = assess_next_action_readiness([row(i, 1 + (i % 3), "a") for i in range(5)])
    assert result["status"] == "FAIL"
    assert "training_examples" in result["gates"]


def test_chronological_split_has_no_randomization() -> None:
    rows = [row(i, i + 1, "a" if i % 2 else "b") for i in range(14)]
    train, validation = chronological_split(rows, holdout_days=3)
    assert train and validation
    assert max(item["observation_cutoff_utc"] for item in train) < min(item["observation_cutoff_utc"] for item in validation)


def test_baselines_are_evaluable_without_model_dependencies() -> None:
    rows = [row(i, i + 1, "a" if i % 2 else "b") for i in range(14)]
    result = evaluate_baselines(rows, holdout_days=3)
    assert result["status"] == "OK"
    assert "BASELINE_MOST_FREQUENT_ACTION" in result["baselines"]
    assert "BASELINE_CONDITIONAL_RECENCY_FREQUENCY" in result["baselines"]


def test_property_scope_rejection_and_not_ready_abstention() -> None:
    ranker = NextActionRankerV1("pro-a")
    with pytest.raises(ValueError, match="PROPERTY_SCOPE_MISMATCH"):
        ranker.fit([row(1, 1).copy() | {"property_id_pseudo": "pro-b"}])
    decision = ranker.predict_one(row(1, 1))
    assert decision.prediction_decision is PredictionDecision.ABSTAIN
    assert decision.abstention_reason == "MODEL_NOT_READY"


def test_confidence_threshold_comes_from_validation_evidence() -> None:
    result = choose_abstention_threshold(["a", "a", "b"], [[.8, .2], [.7, .3], [.6, .4]], ["a", "b"])
    assert result["method"] == "validation_precision_coverage_grid"
    assert result["threshold"] is not None


def test_timing_metrics_are_robust() -> None:
    result = timing_metrics([10, 20, 30], [12, 18, 100])
    assert result["mae_minutes"] == pytest.approx(24.666667)
    assert "p90_absolute_error_minutes" in result
