from pathlib import Path
from pydantic import ValidationError
import pytest

from casahost_ml.snapshots.parquet import (
    SnapshotSchemaError,
    canonical_arrow_table,
    canonical_arrow_schema,
    read_snapshot,
    read_snapshot_metadata,
    validate_snapshot_schema,
    write_snapshot,
)


def test_empty_snapshot_is_valid_and_reproducible(tmp_path: Path):
    path, report = write_snapshot([], {"status": "INSUFFICIENT_DATA", "exclusion_counts": {},
                                      "validation_mode": "PRODUCTION"}, tmp_path, "schedule_opportunity_events_v1", "1.0")
    assert path.exists()
    assert path.suffix == ".parquet"
    assert report["snapshot"]["row_count"] == 0
    assert report["snapshot"]["property_count"] == 0
    assert report["snapshot"]["validation_mode"] == "PRODUCTION"
    assert read_snapshot(path) == []


def test_owner_behavior_snapshot_is_explicitly_non_production(tmp_path: Path):
    _, report = write_snapshot([], {
        "status": "INSUFFICIENT_OWNER_BEHAVIOR_DATA",
        "validation_mode": "OWNER_BEHAVIOR_VALIDATION",
        "dataset_policy": "NON_PRODUCTION_OWNER_ATTESTED_SIMULATOR_TARGETED_DEVELOPMENT_HISTORICAL_BEHAVIOR_OFFLINE_RESEARCH_ONLY",
        "exclusion_counts": {},
    }, tmp_path, "owner_behavior_events_v1", "owner_behavior_events_schema_v1")
    metadata = report["snapshot"]
    assert metadata["validation_mode"] == "OWNER_BEHAVIOR_VALIDATION"
    assert metadata["dataset_policy"].startswith("NON_PRODUCTION")
    assert metadata["filters"]["data_environment"] == ["DEVELOPMENT"]
    assert metadata["filters"]["physical_source"] == ["REAL_CONTROLLER", "SIMULATOR"]


def test_snapshot_round_trip_preserves_typed_event(tmp_path: Path, event_factory):
    events = [event_factory(0), event_factory(1, 19 * 60 + 2)]
    path, report = write_snapshot(events, {"status": "OK", "exclusion_counts": {}}, tmp_path, "schedule_opportunity_events_v1", "1.0")
    loaded = read_snapshot(path)
    assert [event.dataset_event_id for event in loaded] == [event.dataset_event_id for event in events]
    assert report["snapshot"]["content_sha256"]


def test_snapshot_checksum_is_order_independent(tmp_path: Path, event_factory):
    events = [event_factory(1), event_factory(0)]
    _, first = write_snapshot(events, {"status": "OK", "exclusion_counts": {}}, tmp_path / "a", "v1", "1.0")
    _, second = write_snapshot(list(reversed(events)), {"status": "OK", "exclusion_counts": {}}, tmp_path / "b", "v1", "1.0")
    assert first["snapshot"]["content_sha256"] == second["snapshot"]["content_sha256"]


def test_unknown_timezone_is_rejected(event_factory):
    event = event_factory(0)
    payload = event.model_dump()
    payload["property_timezone"] = "Mars/OlympusMons"
    try:
        from casahost_ml.schemas import ScheduleOpportunityEvent
        ScheduleOpportunityEvent(**payload)
    except ValidationError:
        return
    raise AssertionError("invalid IANA timezone must not enter the dataset")


def test_frozen_v1_schema_matches_canonical_contract():
    path = Path(__file__).parents[1] / "snapshots" / "owner_behavior_validation_v1.parquet"
    result = validate_snapshot_schema(path)
    assert result["schema_version"] == "schedule_opportunity_events_schema_v1"
    assert str(canonical_arrow_schema().field("requested_at_utc").type) == "timestamp[us, tz=UTC]"


def test_json_metadata_sidecar_is_not_sent_to_pyarrow_parquet_reader():
    path = Path(__file__).parents[1] / "snapshots" / "owner_behavior_validation_v1.metadata.json"
    metadata = read_snapshot_metadata(path)
    assert metadata["row_count"] == 372


def test_invalid_parquet_metadata_reports_the_exact_safe_arrow_stage(tmp_path: Path):
    path = tmp_path / "metadata.parquet"
    path.write_text("{\"row_count\": 1}", encoding="utf-8")
    with pytest.raises(SnapshotSchemaError) as raised:
        read_snapshot_metadata(path)
    assert raised.value.code == "ArrowInvalid"
    assert raised.value.pipeline_stage == "READ_V1_METADATA"
    diagnostics = raised.value.diagnostics()
    assert diagnostics["exception_type"] == "ArrowInvalid"
    assert "Parquet magic bytes not found" in diagnostics["exception_message"]


def test_single_incremental_row_with_all_null_optional_field_is_canonical(event_factory):
    event = event_factory(0).model_copy(update={"room_id_pseudo": None})
    table = canonical_arrow_table([event], stage="INCREMENTAL_SCHEMA_CAST")
    assert str(table.schema.field("room_id_pseudo").type) == "large_string"
    assert str(table.schema.field("requested_at_utc").type) == "timestamp[us, tz=UTC]"
    assert str(table.schema.field("local_datetime").type) == "timestamp[us, tz=Africa/Casablanca]"
    assert table.column("room_id_pseudo").null_count == 1


def test_canonical_cast_fails_closed_for_missing_required_columns(monkeypatch, event_factory):
    import casahost_ml.snapshots.parquet as parquet

    class BrokenFrame:
        def to_arrow(self):
            import pyarrow as pa
            return pa.table({"dataset_event_id": pa.array(["only-id"])})

    monkeypatch.setattr(parquet, "_polars_frame", lambda _events: BrokenFrame())
    with pytest.raises(SnapshotSchemaError) as raised:
        parquet.canonical_arrow_table([event_factory(0)])
    assert raised.value.code == "SNAPSHOT_SCHEMA_COLUMNS_INVALID"
