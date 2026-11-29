from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from casahost_ml.models.ranker import NextActionRankerV1
from casahost_ml.models.registry import (
    load_ranker_artifact,
    load_time_estimator_artifact,
    write_ranker_artifact,
    write_time_estimator_artifact,
)
from casahost_ml.models.timing import PerPropertyTimeWindowEstimatorV1
from casahost_ml.models.tracking import log_mlflow_run


def _row(index: int, target: str) -> dict:
    day = index % 21
    stamp = datetime(2026, 1, 1, 18, index % 50, tzinfo=timezone.utc) + timedelta(days=day)
    return {
        "feature_row_id": f"r5.3-{index}",
        "property_id_pseudo": "pro-r5.3",
        "room_id_pseudo": "room-a",
        "observation_cutoff_utc": stamp,
        "observation_local_date": stamp.date(),
        "local_hour": stamp.hour,
        "hour_sin": 0.0,
        "hour_cos": 1.0,
        "day_of_week": stamp.isoweekday(),
        "dow_sin": 0.0,
        "dow_cos": 1.0,
        "is_weekend": stamp.isoweekday() >= 6,
        "minutes_since_previous_action": 10.0,
        "minutes_since_same_action": 20.0,
        "same_action_count_1d": 1,
        "same_action_count_7d": 2,
        "same_action_count_30d": 3,
        "device_action_count_1d": 1,
        "device_action_count_7d": 2,
        "distinct_days_same_action_7d": 2,
        "distinct_days_same_action_30d": 3,
        "recent_same_action_frequency": 0.2,
        "same_action_recency_minutes": 20.0,
        "same_device_recency_minutes": 20.0,
        "previous_device_id_pseudo": "dev-a",
        "previous_device_type": "LIGHT",
        "previous_capability": "TURN_ON",
        "previous_normalized_action": "ON",
        "previous_normalized_value": None,
        "target_next_device_id_pseudo": target,
        "target_next_device_type": "LIGHT",
        "target_next_capability": "TURN_ON",
        "target_next_normalized_action": "ON",
        "target_next_normalized_value": None,
        "target_minutes_until_next_action": 15.0 + (index % 3),
    }


@pytest.mark.skipif(pytest.importorskip("xgboost", reason="R5.3 model extra not installed") is None, reason="xgboost unavailable")
def test_serialized_components_reload_with_equal_predictions_and_scope(tmp_path) -> None:
    rows = [_row(index, f"dev-{index % 3}") for index in range(168)]
    ranker = NextActionRankerV1("pro-r5.3")
    ranker_result = ranker.fit(rows)
    assert ranker_result["status"] == "TRAINED"
    timing = PerPropertyTimeWindowEstimatorV1("pro-r5.3")
    timing_result = timing.fit(rows)
    assert timing_result["status"] == "TRAINED"

    root = tmp_path / "models"
    ranker_artifact = write_ranker_artifact(
        ranker, root, training_result=ranker_result,
        dataset_version="dataset-r5.3", source_snapshot_checksum="source",
        feature_artifact_checksum="features", lifecycle_status="VALIDATED",
    )
    time_artifact = write_time_estimator_artifact(
        timing, root, training_result=timing_result,
        dataset_version="dataset-r5.3", source_snapshot_checksum="source",
        feature_artifact_checksum="features",
        metadata_extra={"sklearn_version": "1.5.2", "scipy_version": "1.18.1"},
    )
    loaded_ranker = load_ranker_artifact(
        root, "pro-r5.3", expected_feature_artifact_checksum="features",
        expected_source_snapshot_checksum="source",
    )
    loaded_timing = load_time_estimator_artifact(
        root, "pro-r5.3", expected_feature_artifact_checksum="features",
        expected_source_snapshot_checksum="source",
    )
    sample = rows[:8]
    assert ranker.predict_proba(sample) == loaded_ranker.predict_proba(sample)
    assert timing.predict(sample) == loaded_timing.predict(sample)
    with pytest.raises(ValueError, match="MODEL_ARTIFACT_NOT_FOUND"):
        load_ranker_artifact(root, "pro-other")
    assert ranker_artifact["artifact_checksum"]
    assert time_artifact["metadata_checksum"]


def test_mlflow_file_tracking_is_local_and_safe(tmp_path) -> None:
    result = log_mlflow_run(
        tracking_uri=f"file:{tmp_path / 'mlruns'}",
        experiment_name="casahost/test-r5.3",
        property_id_pseudo="pro-r5.3",
        params={"feature_version": "next_action_features_v1"},
        metrics={"top_1_accuracy": 0.5},
        component="ACTION_RANKER",
    )
    if result["status"] == "NOT_RUN":
        pytest.skip(result.get("reason", "MLflow unavailable"))
    assert result["status"] == "PASS"
    assert result["run_id"]
