from datetime import datetime, timezone

from casahost_ml.extraction.postgres import _eligible_row, _legacy_capability_report
from casahost_ml.extraction.owner_behavior_manifest import OwnerBehaviorValidationManifest


def _row(**overrides):
    values = {
        "command_id": 1, "device_id": 10, "property_id": 20, "room_id": 30,
        "device_type": "LIGHT", "capability": "TURN_ON", "parameters": "{}",
        "requested_at": datetime(2026, 1, 2, 18, 0, tzinfo=timezone.utc), "status": "SUCCESS",
        "requested_by_user_id": 99, "scene_execution_id": None, "environment": "PRODUCTION",
        "physical_source": "REAL_CONTROLLER", "property_timezone": "Africa/Casablanca",
        "allowed_values_json": None, "min_value": None, "max_value": None,
        "room_property_id": 20,
    }
    values.update(overrides)
    return tuple(values[key] for key in (
        "command_id", "device_id", "property_id", "room_id", "device_type", "capability",
        "parameters", "requested_at", "status", "requested_by_user_id", "scene_execution_id",
        "environment", "physical_source", "property_timezone", "allowed_values_json",
        "min_value", "max_value", "room_property_id"))


def test_extraction_is_property_consistent_and_excludes_automation_lineage():
    exclusions = {}
    assert _eligible_row(_row(room_property_id=999), None, exclusions) is None
    assert exclusions["INVALID_SCOPE"] == 1
    assert _eligible_row(_row(scene_execution_id=44), None, exclusions) is None
    assert exclusions["AUTOMATED_SCENE_LINEAGE"] == 1


def test_eligible_row_is_privacy_safe_and_localized():
    event = _eligible_row(_row(), None, {})
    assert event is not None
    assert event.origin == "DIRECT_MANUAL_OWNER"
    assert event.property_timezone == "Africa/Casablanca"
    assert event.normalized_action == "ON"
    assert not hasattr(event, "requested_by_user_id")


def test_controlled_validation_accepts_only_development_real_controller():
    exclusions = {}
    event = _eligible_row(_row(environment="DEVELOPMENT"), None, exclusions, "CONTROLLED_VALIDATION")
    assert event is not None
    assert event.data_environment == "DEVELOPMENT"
    assert _eligible_row(_row(environment="PRODUCTION"), None, exclusions, "CONTROLLED_VALIDATION") is None


def test_legacy_provenance_is_excluded_without_guessing():
    exclusions = {}
    assert _eligible_row(_row(environment="UNKNOWN"), None, exclusions) is None
    assert exclusions["UNKNOWN_ENVIRONMENT"] == 1
    exclusions = {}
    assert _eligible_row(_row(physical_source="UNKNOWN"), None, exclusions) is None
    assert exclusions["UNKNOWN_PHYSICAL_SOURCE"] == 1


def test_schema_capability_report_marks_pre_r1_database():
    report = _legacy_capability_report({"device_commands": {"id"}, "housings": {"id"}})
    assert report["legacy_unclassified_reality"] is True
    assert report["device_commands_environment"] is False
    assert report["housings_timezone"] is False


def _owner_row(**overrides):
    values = {
        "command_id": 7, "device_id": 10, "controller_node_id": 5,
        "property_id": 20, "room_id": 30, "device_type": "LIGHT",
        "capability": "TURN_ON", "parameters": "{}",
        "requested_at": datetime(2026, 1, 2, 18, 0, tzinfo=timezone.utc),
        "status": "SUCCESS", "requested_by_user_id": 99,
        "scene_execution_id": None, "environment": "UNKNOWN",
        "physical_source": "UNKNOWN", "property_timezone": "Africa/Casablanca",
        "allowed_values_json": None, "min_value": None, "max_value": None,
        "room_property_id": 20,
    }
    values.update(overrides)
    return tuple(values[key] for key in (
        "command_id", "device_id", "controller_node_id", "property_id", "room_id",
        "device_type", "capability", "parameters", "requested_at", "status",
        "requested_by_user_id", "scene_execution_id", "environment", "physical_source",
        "property_timezone", "allowed_values_json", "min_value", "max_value",
        "room_property_id"))


def _owner_manifest(classification="APPROVED_OWNER_BEHAVIOR"):
    return OwnerBehaviorValidationManifest.model_validate({
        "manifest_version": "owner-behavior-validation-v1",
        "source_schema_version": "28",
        "validation_mode": "OWNER_BEHAVIOR_VALIDATION",
        "review_status": "APPROVED",
        "created_at_utc": "2026-01-01T00:00:00Z",
        "entries": [{
            "property_id": 20, "device_id": 10, "controller_node_id": 5,
            "capability_code": "TURN_ON", "from_utc": "2026-01-01T00:00:00Z",
            "to_utc": "2026-02-01T00:00:00Z", "review_classification": classification,
            "approved_data_environment": "DEVELOPMENT",
            "approved_physical_source": "SIMULATOR",
            "review_reason": "bounded review evidence; no test signature observed",
        }],
    })


def test_owner_behavior_review_allows_reviewed_human_intent_on_simulator():
    event = _eligible_row(_owner_row(), None, {}, "OWNER_BEHAVIOR_VALIDATION", None, _owner_manifest())
    assert event is not None
    assert event.data_environment == "DEVELOPMENT"
    assert event.physical_source == "SIMULATOR"


def test_owner_behavior_rejected_review_cannot_enter_dataset():
    exclusions = {}
    assert _eligible_row(_owner_row(), None, exclusions, "OWNER_BEHAVIOR_VALIDATION", None,
                         _owner_manifest("REJECTED_TEST_OR_AUTOMATED")) is None
    assert exclusions["OWNER_BEHAVIOR_NOT_APPROVED"] == 1


def test_known_test_command_exclusion_overrides_owner_attestation():
    manifest = _owner_manifest()
    entry = manifest.entries[0].model_copy(update={"excluded_command_ids": [7]})
    manifest = manifest.model_copy(update={"entries": [entry]})
    exclusions = {}
    assert _eligible_row(_owner_row(), None, exclusions, "OWNER_BEHAVIOR_VALIDATION", None,
                         manifest) is None
    assert exclusions["OWNER_BEHAVIOR_NOT_APPROVED"] == 1
