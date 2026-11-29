from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

import pytest

from casahost_ml.models.recommendation import (
    MODEL_VERSION,
    RecommendationContractError,
    RecommendationReadinessConfig,
    PerPropertyScheduleOpportunityModelV1,
    assess_recommendation_readiness,
    chronological_split_candidates,
    deterministic_recommendation_baseline,
)
from casahost_ml.models.recommendation_pipeline import (
    candidate_arrow_schema,
    label_routine_persistence,
    train_schedule_opportunity_model,
    write_candidate_dataset,
)
from casahost_ml.models.recommendation_registry import load_recommendation_artifact


def candidate(index: int, *, positive: bool, property_id: str = "property-a") -> dict:
    end = date(2026, 1, 1) + timedelta(days=index)
    return {
        "candidate_id": f"candidate-{index}", "property_id_pseudo": property_id,
        "room_id_pseudo": "room-bedroom", "device_id_pseudo": "device-light",
        "capability": "TURN_ON", "normalized_action": "ON", "normalized_value": "ON",
        "property_timezone": "Africa/Casablanca", "occurrence_count": 6 if positive else 1,
        "distinct_local_days": 6 if positive else 1, "representative_local_time": "19:00",
        "circular_time_dispersion_minutes": 5.0 if positive else 90.0,
        "occurrence_ratio": 0.8 if positive else 0.2, "days_since_last_occurrence": 1,
        "recent_occurrence_count": 3 if positive else 1,
        "weekday_consistency": 0.8 if positive else 0.2, "weekend_consistency": 0.5,
        "recent_vs_historical_frequency": 1.2 if positive else 0.3,
        "routine_strength": 0.9 if positive else 0.1, "observation_window_days": 30,
        "eligibility_state": "ELIGIBLE", "observation_window_start": end - timedelta(days=30),
        "observation_window_end": end, "routine_persistence": positive,
        "target_version": "routine_persistence_v1",
    }


def test_readiness_abstains_without_candidates() -> None:
    result = assess_recommendation_readiness([], property_id_pseudo="property-a")
    assert result["SCHEDULE_RECOMMENDATION_MODEL_READINESS_V1"] == "NOT_READY"
    assert result["reason"] == "NO_CANDIDATES"


def test_chronological_split_has_no_date_overlap() -> None:
    rows = [candidate(index, positive=index % 2 == 0) for index in range(12)]
    train, validation = chronological_split_candidates(rows, holdout_days=3)
    assert train and validation
    assert max(row["observation_window_end"] for row in train) < min(row["observation_window_end"] for row in validation)


def test_routine_persistence_target_uses_only_strictly_later_window() -> None:
    earlier = candidate(1, positive=False)
    later = candidate(40, positive=False)
    assert label_routine_persistence([earlier], [later])[0]["routine_persistence"] is True
    assert label_routine_persistence([later], [earlier])[0]["routine_persistence"] is False


def test_model_is_property_scoped_and_serializable(tmp_path: Path) -> None:
    rows = [candidate(index, positive=index % 2 == 0) for index in range(16)]
    model = PerPropertyScheduleOpportunityModelV1("property-a")
    result = model.fit(rows, config=RecommendationReadinessConfig(min_holdout_examples=2))
    assert result["status"] == "TRAINED"
    assert result["baseline_comparison"] in {
        "MODEL_BETTER", "BASELINE_BETTER", "NO_MEANINGFUL_IMPROVEMENT", "INSUFFICIENT_EVALUATION_DATA",
    }
    with pytest.raises(RecommendationContractError, match="PROPERTY_SCOPE_MISMATCH"):
        model.predict(rows[0], requested_property_id_pseudo="property-b")


def test_policy_abstains_for_existing_schedule_and_duplicate() -> None:
    rows = [candidate(index, positive=index % 2 == 0) for index in range(16)]
    model = PerPropertyScheduleOpportunityModelV1("property-a")
    model.fit(rows, config=RecommendationReadinessConfig(min_holdout_examples=2))
    existing = model.predict(rows[0], equivalent_schedule_exists=True)
    duplicate = model.predict(rows[0], equivalent_recommendation_exists=True)
    assert existing.prediction_decision == "ABSTAIN"
    assert existing.abstention_reason == "EXISTING_SCHEDULE"
    assert duplicate.abstention_reason == "DUPLICATE_RECOMMENDATION"


def test_candidate_artifact_and_pipeline_do_not_touch_operations(tmp_path: Path) -> None:
    rows = [candidate(index, positive=index % 2 == 0) for index in range(16)]
    artifact = tmp_path / "candidates.parquet"
    metadata = tmp_path / "candidates.metadata.json"
    write_candidate_dataset(rows, artifact, metadata, property_id_pseudo="property-a", validation_mode="SYNTHETIC_TEST_FIXTURE")
    assert candidate_arrow_schema().field("routine_persistence").nullable
    report = train_schedule_opportunity_model(
        artifact, property_id_pseudo="property-a", model_root=tmp_path / "models",
        metadata_path=metadata, tracking_uri="",
    )
    assert report["operational_database_modified"] is False
    assert report["mqtt_device_execution"] is False
    assert report["model_created"] is True
    loaded = load_recommendation_artifact(tmp_path / "models", "property-a")
    assert loaded.property_id_pseudo == "property-a"
    with pytest.raises(RecommendationContractError, match="MODEL_ARTIFACT_NOT_FOUND"):
        load_recommendation_artifact(tmp_path / "models", "property-b")


def test_real_empty_feature_artifact_is_data_not_ready() -> None:
    result = train_schedule_opportunity_model(
        Path("ml/artifacts/r4-real/schedule_opportunity_features_v1.parquet"),
        property_id_pseudo="pro_765e60a22d9cf236aff0b77f",
        model_root=Path("ml/artifacts/r6-test-no-model"),
        metadata_path=Path("ml/artifacts/r4-real/schedule_opportunity_features_v1.metadata.json"),
        tracking_uri="",
    )
    assert result["model_created"] is False
    assert result["real_model"] == "DATA_NOT_READY"
    assert result["SCHEDULE_RECOMMENDATION_MODEL_READINESS_V1"]["candidate_count"] == 0
