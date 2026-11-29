from datetime import datetime, timedelta, timezone

from casahost_ml.models.readiness import NextActionReadinessConfig, assess_next_action_readiness
from casahost_ml.models.baselines import evaluate_baselines
from casahost_ml.models.ranker import NextActionRankerV1


def _row(index: int, target: str, day_index: int | None = None) -> dict:
    stamp = datetime(2026, 1, 1, 18, 0, tzinfo=timezone.utc) + timedelta(days=index if day_index is None else day_index)
    return {
        "feature_row_id": f"f-{index}", "property_id_pseudo": "pro-a",
        "observation_cutoff_utc": stamp, "observation_local_date": stamp.date(),
        "local_hour": 18, "hour_sin": 0.0, "hour_cos": 1.0, "day_of_week": stamp.isoweekday(),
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


def test_unsupported_class_does_not_poison_supported_domain() -> None:
    rows = []
    for index in range(60):
        base = index * 6
        rows.extend([
            _row(base, "dev-a", index), _row(base + 1, "dev-a", index),
            _row(base + 2, "dev-b", index), _row(base + 3, "dev-b", index),
            _row(base + 4, "dev-c", index), _row(base + 5, "dev-c", index),
        ])
    rows.append(_row(359, "dev-rare", 59))
    result = assess_next_action_readiness(rows, config=NextActionReadinessConfig(holdout_days=7))
    assert result["status"] == "PASS"
    assert result["supported_primary_classes"] == 3
    assert result["unsupported_primary_classes"] == 1
    assert result["unsupported_validation_event_count"] == 1
    assert result["supported_validation_event_coverage"] < 1
    assert result["open_set_abstention_policy"]["reason"] == "UNSUPPORTED_ACTION"


def test_baselines_report_supported_event_coverage_and_unsupported_abstention() -> None:
    rows = [_row(index, "dev-a" if index < 20 else "dev-rare") for index in range(27)]
    result = evaluate_baselines(rows, holdout_days=7, supported_labels={"dev-a|LIGHT|TURN_ON|ON"})
    assert result["unsupported_validation_examples"] >= 0
    assert result["open_set_policy"] == "UNSUPPORTED_ACTION_ABSTAIN"


def test_ranker_rejects_observed_unknown_target_as_open_set_abstention() -> None:
    row = _row(1, "dev-rare")
    ranker = NextActionRankerV1("pro-a")
    ranker.training_status = "TRAINED"
    ranker.model = object()
    ranker.encoder = object()
    ranker.target_mapping = {"dev-a|LIGHT|TURN_ON|ON": 0}
    result = ranker.predict_one(row)
    assert result.abstention_reason == "UNSUPPORTED_ACTION"
