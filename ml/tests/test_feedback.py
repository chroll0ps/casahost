from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from casahost_ml.feedback import (
    FEATURE_CONTRACT_VERSION,
    LABEL_POLICY_VERSION,
    FeedbackSnapshotEvent,
    assess_feedback_readiness,
    build_learning_features,
    label_for_event,
    write_feedback_snapshot,
    write_learning_features,
)


def _event(event_id: str, recommendation: str, event_type: str, *, property_id: str = "pro-a",
           generated_offset: int = 0, feedback_offset: int = 1) -> FeedbackSnapshotEvent:
    generated = datetime(2026, 1, 1, tzinfo=timezone.utc) + timedelta(days=generated_offset)
    occurred = generated + timedelta(hours=feedback_offset)
    return FeedbackSnapshotEvent(
        feedback_event_id=event_id,
        property_id_pseudo=property_id,
        recommendation_id_pseudo=recommendation,
        semantic_fingerprint="sem-light-on",
        recommendation_type="SCHEDULE_OPPORTUNITY",
        source_model_family="PER_PROPERTY_SCHEDULE_OPPORTUNITY",
        source_model_version="baseline-v1",
        source_feature_version="schedule_opportunity_events_v1",
        source_policy_version="SPRING_R9_V1",
        generated_at_utc=generated,
        presented_at_utc=occurred if event_type == "PRESENTED" else None,
        feedback_at_utc=occurred,
        feedback_event_type=event_type,
        explicit_label=label_for_event(event_type),
        data_environment="PRODUCTION",
        validation_mode="LIVE",
        device_id_pseudo="dev-light",
        capability="POWER",
        normalized_action="ON",
    )


def test_label_policy_keeps_neutral_events_unlabeled():
    assert label_for_event("ACCEPTED") == "POSITIVE"
    assert label_for_event("DISMISSED") == "NEGATIVE"
    for event_type in ("PRESENTED", "EXPIRED", "IGNORED", "SUPERSEDED"):
        assert label_for_event(event_type) == "UNLABELED"


def test_learning_examples_are_point_in_time_and_property_scoped():
    events = [
        _event("presented-old", "rec-old", "PRESENTED", generated_offset=0),
        _event("dismissed-old", "rec-old", "DISMISSED", generated_offset=0),
        _event("presented-new", "rec-new", "PRESENTED", generated_offset=5),
        _event("accepted-new", "rec-new", "ACCEPTED", generated_offset=5),
    ]
    examples = build_learning_features(events)
    new = next(item for item in examples if item.recommendation_id_pseudo == "rec-new")
    assert new.feedback_label == "POSITIVE"
    assert new.prior_presented_count == 1
    assert new.prior_dismissed_count == 1
    assert new.prior_accepted_count == 0
    assert new.data_environment == "PRODUCTION"


def test_zero_real_feedback_is_not_ready():
    result = assess_feedback_readiness([])
    assert result["status"] == "NOT_READY"
    assert result["model_created"] is False
    assert result["metrics_available"] is False


def test_feedback_snapshot_and_features_are_immutable(tmp_path: Path):
    events = [_event("presented", "rec-1", "PRESENTED"), _event("accepted", "rec-1", "ACCEPTED")]
    snapshot = write_feedback_snapshot(
        events,
        tmp_path / "recommendation_feedback_validation_v1.parquet",
        tmp_path / "recommendation_feedback_validation_v1.metadata.json",
        {"generated_count": 1, "presented_count": 1, "accepted_count": 1},
    )
    assert snapshot["schema_version"] == "recommendation_feedback_events_schema_v1"
    assert snapshot["content_sha256"]
    features = write_learning_features(
        build_learning_features(events),
        tmp_path / "recommendation_ranking_features_v1.parquet",
        tmp_path / "recommendation_ranking_features_v1.metadata.json",
    )
    assert features["schema_version"] == FEATURE_CONTRACT_VERSION
    with pytest.raises(FileExistsError, match="SNAPSHOT_ALREADY_EXISTS"):
        write_feedback_snapshot(
            events,
            tmp_path / "recommendation_feedback_validation_v1.parquet",
            tmp_path / "recommendation_feedback_validation_v1.metadata.json",
            {},
        )


def test_feedback_contract_versions_are_frozen():
    assert LABEL_POLICY_VERSION == "recommendation_feedback_label_policy_v1"
    assert FEATURE_CONTRACT_VERSION == "recommendation_ranking_features_v1"


def test_feedback_extraction_has_no_operational_write_sql():
    import inspect
    from casahost_ml import feedback

    source = inspect.getsource(feedback.extract_feedback_events).upper()
    assert "INSERT" not in source
    assert "UPDATE" not in source
    assert "DELETE" not in source
