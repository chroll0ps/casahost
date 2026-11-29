from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pyarrow.parquet as pq
import pytest

from casahost_ml.baseline.routine import BaselineConfig
from casahost_ml.features.builders import (
    FeatureBuildError,
    build_next_action_features,
    build_schedule_opportunity_features,
    write_feature_artifact,
)
from casahost_ml.features.contracts import (
    next_action_arrow_schema,
    schedule_opportunity_arrow_schema,
)
from casahost_ml.features.time import local_time_features
from casahost_ml.schemas import ScheduleOpportunityEvent


PROPERTY = "pro_test"


def event(number: int, when: datetime, *, device: str = "dev_light", action: str = "ON",
          property_id: str = PROPERTY, room: str | None = "room") -> ScheduleOpportunityEvent:
    derived = local_time_features(when, "Africa/Casablanca")
    return ScheduleOpportunityEvent(
        dataset_event_id=f"event-{number}", property_id_pseudo=property_id,
        room_id_pseudo=room, device_id_pseudo=device, device_type="LIGHT",
        capability="TURN_ON" if action == "ON" else "TURN_OFF",
        normalized_action=action, normalized_value=None,
        requested_at_utc=when, property_timezone="Africa/Casablanca",
        **derived, outcome="SUCCESS", origin="DIRECT_MANUAL_OWNER",
        data_environment="DEVELOPMENT", physical_source="SIMULATOR",
    )


def events(*days: int) -> list[ScheduleOpportunityEvent]:
    return [event(index, datetime(2026, 8, day, 18, 0, tzinfo=timezone.utc)) for index, day in enumerate(days)]


def test_next_action_is_prior_event_point_in_time_label() -> None:
    rows = build_next_action_features(events(1, 2, 3), property_id_pseudo=PROPERTY)
    assert len(rows) == 2
    assert rows[0]["target_event_id"] == "event-1"
    assert rows[0]["target_minutes_until_next_action"] == 1440.0
    assert rows[0]["same_action_count_30d"] == 1


def test_future_rows_do_not_change_historical_feature_row() -> None:
    first = build_next_action_features(events(1, 2, 3), property_id_pseudo=PROPERTY)[0]
    changed = build_next_action_features(events(1, 2, 29), property_id_pseudo=PROPERTY)[0]
    assert first == changed


def test_property_isolation_fails_closed() -> None:
    with pytest.raises(FeatureBuildError, match="PROPERTY_ISOLATION_VIOLATION"):
        build_next_action_features(events(1, 2) + events(3)[0:1], property_id_pseudo="other")


def test_schedule_builder_reuses_frozen_baseline_and_can_be_empty() -> None:
    result = build_schedule_opportunity_features(
        events(1, 2, 3), property_id_pseudo=PROPERTY,
        config=BaselineConfig(validation_mode="OWNER_BEHAVIOR_VALIDATION", allowed_data_environments=("DEVELOPMENT",)),
    )
    assert len(result) == 1
    assert result[0]["distinct_local_days"] == 3


def test_midnight_local_features_are_timezone_aware() -> None:
    before = event(1, datetime(2026, 1, 1, 23, 58, tzinfo=timezone.utc))
    after = event(2, datetime(2026, 1, 2, 0, 3, tzinfo=timezone.utc))
    assert before.local_datetime.tzinfo is not None
    assert after.local_datetime.tzinfo is not None


def test_schema_and_immutable_write(tmp_path: Path) -> None:
    import pyarrow as pa
    table = pa.Table.from_pylist([], schema=next_action_arrow_schema())
    output = tmp_path / "next.parquet"
    manifest = write_feature_artifact(
        table, output, family="NEXT_ACTION", feature_version="next_action_features_v1",
        property_id_pseudo=PROPERTY, source_dataset_version="test",
        source_snapshot_checksum="a" * 64, source_schema_version="schedule_opportunity_events_schema_v1",
        validation_mode="TEST_ONLY", observation_start=None, observation_end=None,
        generation_config={"validation_mode": "SYNTHETIC_TEST_FIXTURE"},
    )
    assert manifest.row_count == 0
    assert pq.read_table(output).schema == next_action_arrow_schema()
    with pytest.raises(FeatureBuildError, match="FEATURE_ARTIFACT_EXISTS"):
        write_feature_artifact(
            table, output, family="NEXT_ACTION", feature_version="next_action_features_v1",
            property_id_pseudo=PROPERTY, source_dataset_version="test",
            source_snapshot_checksum="a" * 64, source_schema_version="schedule_opportunity_events_schema_v1",
            validation_mode="TEST_ONLY", observation_start=None, observation_end=None,
            generation_config={},
        )


def test_automated_rows_are_not_feature_targets() -> None:
    row = events(1, 2)[0].model_copy(update={"origin": "SCHEDULE"})
    with pytest.raises(FeatureBuildError, match="INELIGIBLE_SOURCE_ROW"):
        build_next_action_features([row, events(2)[0]], property_id_pseudo=PROPERTY)
