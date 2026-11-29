from datetime import datetime, timezone

import pytest

from casahost_ml.extraction.legacy_manifest import LegacyValidationManifest
from casahost_ml.extraction.postgres import _eligible_row, extract_schedule_events
from casahost_ml.config import PipelineConfig


def _legacy_row(**overrides):
    values = {
        "command_id": 11, "device_id": 10, "controller_node_id": 7,
        "property_id": 20, "room_id": 30, "device_type": "LIGHT",
        "capability": "TURN_ON", "parameters": "{}",
        "requested_at": datetime(2026, 1, 2, 18, 0, tzinfo=timezone.utc),
        "status": "SUCCESS", "requested_by_user_id": 99, "scene_execution_id": None,
        "environment": "UNKNOWN", "physical_source": "UNKNOWN",
        "property_timezone": "Africa/Casablanca", "allowed_values_json": None,
        "min_value": None, "max_value": None, "room_property_id": 20,
    }
    values.update(overrides)
    return tuple(values[key] for key in (
        "command_id", "device_id", "controller_node_id", "property_id", "room_id",
        "device_type", "capability", "parameters", "requested_at", "status",
        "requested_by_user_id", "scene_execution_id", "environment", "physical_source",
        "property_timezone", "allowed_values_json", "min_value", "max_value",
        "room_property_id"))


def _manifest(status="APPROVED"):
    return LegacyValidationManifest.model_validate({
        "manifest_version": "legacy-validation-v1",
        "source_schema_version": "28",
        "validation_mode": "CONTROLLED_VALIDATION_LEGACY",
        "review_status": status,
        "created_at_utc": "2026-01-03T00:00:00Z",
        "entries": [{
            "property_id": 20, "device_id": 10, "controller_node_id": 7,
            "from_utc": "2026-01-01T00:00:00Z", "to_utc": "2026-01-03T00:00:00Z",
            "approved_data_environment": "DEVELOPMENT",
            "approved_physical_source": "REAL_CONTROLLER",
            "review_reason": "Bounded review evidence for one known controller window",
        }] if status == "APPROVED" else [],
    })


def test_manifest_admits_only_bounded_legacy_scope():
    event = _eligible_row(_legacy_row(), None, {}, "CONTROLLED_VALIDATION_LEGACY", _manifest())
    assert event is not None
    assert event.data_environment == "DEVELOPMENT"
    assert event.physical_source == "REAL_CONTROLLER"

    exclusions = {}
    assert _eligible_row(_legacy_row(device_id=999), None, exclusions,
                         "CONTROLLED_VALIDATION_LEGACY", _manifest()) is None
    assert exclusions["LEGACY_SCOPE_NOT_APPROVED"] == 1


def test_pending_manifest_cannot_admit_rows():
    exclusions = {}
    assert _eligible_row(_legacy_row(), None, exclusions,
                         "CONTROLLED_VALIDATION_LEGACY", _manifest("PENDING_REVIEW")) is None
    assert exclusions["LEGACY_SCOPE_NOT_APPROVED"] == 1


def test_manifest_rejects_unbounded_or_overlapping_scopes():
    with pytest.raises(ValueError):
        LegacyValidationManifest.model_validate({
            "manifest_version": "legacy-validation-v1",
            "source_schema_version": "28",
            "validation_mode": "CONTROLLED_VALIDATION_LEGACY",
            "review_status": "APPROVED",
            "created_at_utc": "2026-01-03T00:00:00Z",
            "entries": [],
        })


def test_manifest_checksum_is_deterministic():
    manifest = _manifest()
    assert manifest.computed_sha256() == manifest.computed_sha256()


def test_production_extraction_rejects_legacy_manifest(tmp_path):
    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(_manifest().model_dump_json(), encoding="utf-8")
    config = PipelineConfig(database_url="postgresql://invalid", legacy_manifest=manifest_path)
    with pytest.raises(ValueError, match="production extraction cannot consume"):
        extract_schedule_events(config)
