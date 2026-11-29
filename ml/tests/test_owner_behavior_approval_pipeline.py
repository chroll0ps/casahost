from __future__ import annotations

import json
from datetime import date, datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from casahost_ml.extraction.owner_behavior_approval_pipeline import (
    ApprovedSnapshotError,
    SESSION_ROWS_SQL,
    _sessions,
    _entry_by_parent,
    approved_sessions_from_manifest,
    build_approved_manifest,
    load_approved_manifest,
    write_approved_manifest,
    write_approved_snapshot,
    _command_matches,
    matches_reviewed_legacy_scope,
    build_review_scope_identity_map,
    _legacy_nearby_diagnosis,
    _approved_outer_query_window,
    _expand_whole_second_upper_bound,
    SOURCE_ROW_AUDIT_SQL,
    _raw_source_record,
    hydrate_legacy_review_metadata,
)
from casahost_ml.config import PipelineConfig
from casahost_ml.extraction.owner_behavior_sessions import _Command
from casahost_ml.extraction.review_identity import command_fingerprint


CLASSIFICATION = Path(__file__).parents[1] / "discovery" / "owner_behavior_timing_classification.v1.json"


def test_owner_attested_manifest_has_exact_reviewed_counts():
    payload = json.loads(CLASSIFICATION.read_text(encoding="utf-8"))
    manifest = build_approved_manifest(payload, CLASSIFICATION,
                                       created_at=datetime(2026, 9, 16, tzinfo=timezone.utc))

    assert manifest["policy"] == "OWNER_ATTESTED_OFFLINE_RESEARCH_ONLY"
    assert manifest["approved_session_count"] == 264
    assert manifest["approved_command_count"] == 372
    assert manifest["rejected_session_count"] == 2
    assert manifest["rejected_command_count"] == 6
    assert manifest["excluded_session_count"] == 25
    assert manifest["excluded_command_count"] == 238
    assert manifest["production_provenance_modified"] is False
    assert manifest["operational_database_modified"] is False
    assert set(manifest["approved_session_ids"]).isdisjoint(manifest["rejected_session_ids"])
    assert set(manifest["approved_session_ids"]).isdisjoint(manifest["excluded_session_ids"])


def test_timing_artifact_parent_mapping_is_bounded():
    payload = json.loads(CLASSIFICATION.read_text(encoding="utf-8"))
    parent_manifest = Path(__file__).parents[1] / "discovery" / "owner_behavior_validation_manifest.v2.json"
    mapping = _entry_by_parent(parent_manifest, payload)
    assert list(mapping) == ["A", "B", "C", "D"]
    assert {mapping[label]["property_id"] for label in mapping} == {4}


def test_approved_manifest_is_authoritative_not_timing_reinferred():
    payload = json.loads(CLASSIFICATION.read_text(encoding="utf-8"))
    manifest_path = Path(__file__).parents[1] / "discovery" / "owner_behavior_approved_manifest.v1.json"
    manifest = load_approved_manifest(manifest_path, source_classification_path=CLASSIFICATION)
    tampered = json.loads(json.dumps(payload))
    for session in tampered["subgroups"]:
        session["timing_classification"] = "NO_CANDIDATE"
    approved = approved_sessions_from_manifest(tampered, manifest)
    assert len(approved) == 264
    assert {item["subgroup_id"] for item in approved} == set(manifest["approved_session_ids"])


def test_post_review_session_does_not_change_approved_scope():
    payload = json.loads(CLASSIFICATION.read_text(encoding="utf-8"))
    manifest_path = Path(__file__).parents[1] / "discovery" / "owner_behavior_approved_manifest.v1.json"
    manifest = load_approved_manifest(manifest_path, source_classification_path=CLASSIFICATION)
    changed = json.loads(json.dumps(payload))
    changed["subgroups"].append({
        "subgroup_id": "A-999", "timing_classification": "YES_CANDIDATE",
        "successful_direct_manual_command_count": 999,
    })
    approved = approved_sessions_from_manifest(changed, manifest)
    assert len(approved) == manifest["approved_session_count"]
    assert "A-999" not in {item["subgroup_id"] for item in approved}


def test_manifest_mismatch_fails_closed(tmp_path: Path):
    manifest = {
        "policy": "OWNER_ATTESTED_OFFLINE_RESEARCH_ONLY",
        "approved_session_ids": ["A-01"], "rejected_session_ids": [], "excluded_session_ids": [],
        "approved_session_count": 1, "approved_command_count": 372,
        "rejected_session_count": 0, "rejected_command_count": 0,
        "excluded_session_count": 0, "excluded_command_count": 0,
        "operational_database_modified": False, "production_provenance_modified": False,
    }
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(manifest), encoding="utf-8")
    with pytest.raises(ValueError, match="APPROVED_MANIFEST_EXPECTED_COUNT_MISMATCH"):
        load_approved_manifest(path)


def test_duplicate_session_ids_fail_closed(tmp_path: Path):
    source = tmp_path / "classification.json"
    source.write_text("{}", encoding="utf-8")
    payload = {
        "subgroups": [
            {"subgroup_id": "A-01", "timing_classification": "YES_CANDIDATE",
             "successful_direct_manual_command_count": 1},
            {"subgroup_id": "A-01", "timing_classification": "UNSURE",
             "successful_direct_manual_command_count": 1},
        ]
    }
    with pytest.raises(ValueError, match="DUPLICATE_SESSION_ID"):
        build_approved_manifest(payload, source)


def test_only_yes_sessions_are_approved_for_snapshot():
    payload = {"subgroups": [
        {"subgroup_id": "A-01", "timing_classification": "YES_CANDIDATE"},
        {"subgroup_id": "A-02", "timing_classification": "NO_CANDIDATE"},
        {"subgroup_id": "A-03", "timing_classification": "UNSURE"},
    ]}
    assert [item["subgroup_id"] for item in _sessions(payload, "YES_CANDIDATE")] == ["A-01"]
    assert [item["subgroup_id"] for item in _sessions(payload, "NO_CANDIDATE")] == ["A-02"]
    assert [item["subgroup_id"] for item in _sessions(payload, "UNSURE")] == ["A-03"]


def test_manifest_write_is_immutable_but_safe_to_retry(tmp_path: Path):
    source = tmp_path / "classification.json"
    source.write_text("{}", encoding="utf-8")
    manifest = build_approved_manifest(
        {"subgroups": [{"subgroup_id": "A-01", "timing_classification": "YES_CANDIDATE",
                        "successful_direct_manual_command_count": 1}]},
        source,
        created_at=datetime(2026, 9, 16, tzinfo=timezone.utc),
    )
    path = tmp_path / "manifest.json"
    write_approved_manifest(manifest, path)
    write_approved_manifest({**manifest, "created_at": "2026-09-17T00:00:00Z"}, path)
    with pytest.raises(FileExistsError):
        write_approved_manifest({**manifest, "approved_command_count": 2}, path)


def test_approved_snapshot_is_non_production_and_checksum_is_deterministic(
    tmp_path: Path, event_factory,
):
    events = [event_factory(1, 19 * 60 + 2), event_factory(0)]
    source = tmp_path / "classification.json"
    manifest = tmp_path / "manifest.json"
    source.write_text('{"classification":"owner-attested"}\n', encoding="utf-8")
    manifest.write_text('{"manifest_version":"owner-behavior-approved-v1"}\n', encoding="utf-8")
    report = {
        "approved_session_count": 2,
        "approved_command_count": len(events),
        "operational_database_modified": False,
        "production_provenance_modified": False,
    }

    first = write_approved_snapshot(
        events, tmp_path / "one.parquet", tmp_path / "one.metadata.json",
        manifest_path=manifest, source_classification_path=source, report=report,
    )
    second = write_approved_snapshot(
        list(reversed(events)), tmp_path / "two.parquet", tmp_path / "two.metadata.json",
        manifest_path=manifest, source_classification_path=source, report=report,
    )

    assert first["row_count"] == 2
    assert first["content_sha256"] == second["content_sha256"]
    assert first["dataset_label"] == ["NON_PRODUCTION", "OWNER_ATTESTED", "OFFLINE_RESEARCH_ONLY"]
    assert first["operational_database_modified"] is False
    assert first["production_provenance_modified"] is False


def test_snapshot_rejects_empty_approved_selection(tmp_path: Path):
    source = tmp_path / "classification.json"
    manifest = tmp_path / "manifest.json"
    source.write_text("{}", encoding="utf-8")
    manifest.write_text("{}", encoding="utf-8")
    with pytest.raises(ValueError, match="APPROVED_SNAPSHOT_EMPTY"):
        write_approved_snapshot(
            [], tmp_path / "empty.parquet", tmp_path / "empty.metadata.json",
            manifest_path=manifest, source_classification_path=source,
            report={"operational_database_modified": False},
        )


def test_snapshot_manifest_count_mismatch_fails_closed(tmp_path: Path, event_factory):
    source = tmp_path / "classification.json"
    manifest = tmp_path / "manifest.json"
    source.write_text("{}", encoding="utf-8")
    manifest.write_text("{}", encoding="utf-8")
    with pytest.raises(ValueError, match="APPROVED_SNAPSHOT_COUNT_MISMATCH"):
        write_approved_snapshot(
            [event_factory(0)], tmp_path / "mismatch.parquet", tmp_path / "mismatch.metadata.json",
            manifest_path=manifest, source_classification_path=source,
            report={"expected_approved_command_count": 372},
        )


def test_snapshot_error_detail_is_safe_and_structured():
    error = ApprovedSnapshotError(
        "APPROVED_COMMAND_COUNT_MISMATCH",
        {"expected": 372, "observed": 371, "missing": 1, "extra": 0},
    )
    assert error.code == "APPROVED_COMMAND_COUNT_MISMATCH"
    assert error.detail == {"expected": 372, "observed": 371, "missing": 1, "extra": 0}
    assert "password" not in str(error).lower()


def test_approved_extraction_is_select_only():
    sql = SESSION_ROWS_SQL.upper()
    assert sql.lstrip().startswith("SELECT")
    assert not any(token in sql for token in ("INSERT", "UPDATE", "DELETE", "ALTER", "DROP", "TRUNCATE"))


def test_review_scope_identity_is_not_an_ordinal_and_survives_appended_history():
    payload = json.loads((Path(__file__).parents[1] / "discovery" / "owner_behavior_timing_classification.v1.json").read_text(encoding="utf-8"))
    parent = Path(__file__).parents[1] / "discovery" / "owner_behavior_validation_manifest.v2.json"
    before = build_review_scope_identity_map(payload, parent)["A-02"]["review_scope_fingerprint"]
    changed = json.loads(json.dumps(payload))
    changed["subgroups"].append({
        **changed["subgroups"][0], "subgroup_id": "A-00", "local_date": "2026-09-16",
    })
    # A post-review session is not allowed to change the reviewed A-02 key.
    assert before == build_review_scope_identity_map(changed, parent)["A-02"]["review_scope_fingerprint"]


def test_legacy_one_row_scope_accepts_subsecond_timestamp_without_ordinal_lookup():
    session = {
        "local_date": "2026-08-28",
        "local_start_time": "19:27:34",
        "local_end_time": "19:27:34",
        "property_timezone": "Africa/Casablanca",
        "action_value_distribution": {"SET_POSITION=50": 1},
    }
    entry = {
        "property_id": 4, "device_id": 10, "controller_node_id": 4,
        "capability_code": "SET_POSITION",
        "from_utc": "2026-08-26T23:55:20.085289Z",
        "to_utc": "2026-09-15T10:33:34.612511Z",
    }
    local = datetime(2026, 8, 28, 19, 27, 34, 812345, tzinfo=ZoneInfo("Africa/Casablanca"))
    command = _Command(
        command_id=9001, property_id=4, room_id=1, device_id=10,
        controller_node_id=4, device_name="Curtain", device_type="CURTAIN",
        capability="SET_POSITION", normalized_action="SET_POSITION",
        normalized_value="50", requested_at_utc=local.astimezone(timezone.utc),
        local_datetime=local, local_date=date(2026, 8, 28),
        property_timezone="Africa/Casablanca", request_id_pattern=False,
        data_environment="UNKNOWN", physical_source="UNKNOWN",
        controller_type="RASPBERRY_PI", controller_physical_source="SIMULATOR",
    )
    assert _command_matches(command, session, entry)
    assert not _command_matches(command, session, {**entry, "property_id": 5})
    exact_session = {**session, "reviewed_command_fingerprints": [command_fingerprint(command)]}
    assert _command_matches(command, exact_session, entry)
    later = command.__class__(**{**command.__dict__, "local_datetime": local.replace(second=35),
                                 "local_date": date(2026, 8, 28),
                                 "requested_at_utc": local.replace(second=35).astimezone(timezone.utc)})
    assert not _command_matches(later, session, entry)


@pytest.mark.parametrize("microsecond", [1, 812345, 999999])
def test_legacy_second_bucket_accepts_all_subsecond_rows_but_not_next_second(microsecond: int):
    session = {
        "local_date": "2026-08-28", "local_start_time": "19:27:34",
        "local_end_time": "19:27:34", "property_timezone": "Africa/Casablanca",
        "action_value_distribution": {"SET_POSITION=50": 1}, "reviewed_command_fingerprints": [],
    }
    entry = {
        "property_id": 4, "device_id": 10, "controller_node_id": 4,
        "capability_code": "SET_POSITION",
        "from_utc": "2026-08-26T23:55:20.085289Z",
        "to_utc": "2026-09-15T10:33:34.612511Z",
    }
    local = datetime(2026, 8, 28, 19, 27, 34, microsecond,
                     tzinfo=ZoneInfo("Africa/Casablanca"))
    command = _Command(
        command_id=9100 + microsecond, property_id=4, room_id=1, device_id=10,
        controller_node_id=4, device_name="Curtain", device_type="CURTAIN",
        capability="SET_POSITION", normalized_action="SET_POSITION",
        normalized_value="50", requested_at_utc=local.astimezone(timezone.utc),
        local_datetime=local, local_date=local.date(),
        property_timezone="Africa/Casablanca", request_id_pattern=False,
        data_environment="UNKNOWN", physical_source="UNKNOWN",
        controller_type="RASPBERRY_PI", controller_physical_source="SIMULATOR",
    )
    assert _command_matches(command, session, entry)
    next_second = command.__class__(**{
        **command.__dict__,
        "local_datetime": local.replace(second=35),
        "local_date": local.date(),
        "requested_at_utc": local.replace(second=35).astimezone(timezone.utc),
    })
    assert not _command_matches(next_second, session, entry)


def test_canonical_inner_membership_ignores_stale_parent_boundary_and_matches_diagnostic():
    """The reviewed local interval, not stale parent metadata, is authoritative."""
    session = {
        "local_date": "2026-08-28", "local_start_time": "19:27:34",
        "local_end_time": "19:27:34", "property_timezone": "Africa/Casablanca",
        "action_value_distribution": {"SET_POSITION=50": 1},
    }
    # This parent bound predates the reviewed source row.  It is lineage only
    # and must not cause the exact inner matcher to reject the row.
    entry = {
        "property_id": 4, "device_id": 10, "controller_node_id": 4,
        "capability_code": "SET_POSITION",
        "from_utc": "2026-08-28T18:27:34.000000Z",
        "to_utc": "2026-08-28T18:27:34.100000Z",
    }
    local = datetime(2026, 8, 28, 19, 27, 34, 683521,
                     tzinfo=ZoneInfo("Africa/Casablanca"))
    command = _Command(
        command_id=9301, property_id=4, room_id=1, device_id=10,
        controller_node_id=4, device_name="Curtain", device_type="CURTAIN",
        capability="SET_POSITION", normalized_action="SET_POSITION",
        normalized_value="50", requested_at_utc=local.astimezone(timezone.utc),
        local_datetime=local, local_date=local.date(),
        property_timezone="Africa/Casablanca", request_id_pattern=False,
        data_environment="UNKNOWN", physical_source="UNKNOWN",
        controller_type="RASPBERRY_PI", controller_physical_source="SIMULATOR",
    )
    assert matches_reviewed_legacy_scope(command, session, entry)
    assert _command_matches(command, session, entry)
    category, detail = _legacy_nearby_diagnosis(session, entry, [command], window_seconds=2)
    assert category == "SUBSECOND_BOUNDARY"
    assert detail["same_scope_same_action_count"] == 1
    assert detail["candidates"][0]["inner_reviewed_scope_membership"] is True


def test_canonical_inner_membership_handles_multi_command_scope_and_next_second():
    """C-91-style multi-command scopes include the whole half-open interval."""
    session = {
        "local_date": "2026-08-28", "local_start_time": "12:54:44",
        "local_end_time": "12:57:00", "property_timezone": "Africa/Casablanca",
        "action_value_distribution": {"SET_POSITION=50": 2},
    }
    entry = {
        "property_id": 4, "device_id": 10, "controller_node_id": 4,
        "capability_code": "SET_POSITION",
        "from_utc": "2026-08-28T11:54:44Z", "to_utc": "2026-08-28T11:54:44.1Z",
    }

    def command(command_id: int, local: datetime) -> _Command:
        return _Command(
            command_id=command_id, property_id=4, room_id=1, device_id=10,
            controller_node_id=4, device_name="Curtain", device_type="CURTAIN",
            capability="SET_POSITION", normalized_action="SET_POSITION",
            normalized_value="50", requested_at_utc=local.astimezone(timezone.utc),
            local_datetime=local, local_date=local.date(),
            property_timezone="Africa/Casablanca", request_id_pattern=False,
            data_environment="UNKNOWN", physical_source="UNKNOWN",
            controller_type="RASPBERRY_PI", controller_physical_source="SIMULATOR",
        )

    zone = ZoneInfo("Africa/Casablanca")
    first = command(9401, datetime(2026, 8, 28, 12, 54, 44, 1, tzinfo=zone))
    last = command(9402, datetime(2026, 8, 28, 12, 56, 59, 999999, tzinfo=zone))
    next_second = command(9403, datetime(2026, 8, 28, 12, 57, 1, 0, tzinfo=zone))
    assert _command_matches(first, session, entry)
    assert _command_matches(last, session, entry)
    assert not _command_matches(next_second, session, entry)
    category, detail = _legacy_nearby_diagnosis(session, entry, [first, last, next_second], window_seconds=2)
    assert detail["same_scope_same_action_count"] == 3
    assert [item["inner_reviewed_scope_membership"] for item in detail["candidates"]] == [True, True, False]
    assert category == "SUBSECOND_BOUNDARY"


def test_outer_window_expands_whole_second_upper_bound_without_fuzzy_tolerance():
    end = datetime(2026, 9, 15, 10, 33, 34, tzinfo=timezone.utc)
    expanded, did_expand = _expand_whole_second_upper_bound(end)
    assert did_expand is True
    assert expanded == datetime(2026, 9, 15, 10, 33, 35, tzinfo=timezone.utc)

    config = PipelineConfig(
        observation_start="2026-08-26T23:55:20Z",
        observation_end="2026-09-15T10:33:34Z",
    )
    payload = {"subgroups": [{
        "subgroup_id": "A-01", "parent_group": "A", "local_date": "2026-09-15",
        "local_start_time": "14:20:11", "local_end_time": "14:20:11",
        "property_timezone": "Africa/Casablanca", "successful_direct_manual_command_count": 1,
    }]}
    manifest = {"approved_session_ids": ["A-01"], "approved_command_count": 1}
    start, query_end, metadata = _approved_outer_query_window(config, payload, manifest)
    assert start == datetime(2026, 9, 15, 13, 20, 11, tzinfo=timezone.utc)
    assert query_end == datetime(2026, 9, 15, 13, 20, 12, tzinfo=timezone.utc)
    assert metadata["outer_window_source"] == "APPROVED_REVIEW_SCOPES"
    assert metadata["parent_manifest_is_restrictive"] is False


def test_outer_window_expands_configured_whole_second_when_it_is_the_latest_bound():
    config = PipelineConfig(observation_end="2026-09-15T10:33:34Z")
    payload = {"subgroups": [{
        "subgroup_id": "A-01", "parent_group": "A", "local_date": "2026-09-15",
        "local_start_time": "14:20:11", "local_end_time": "14:20:11",
        "property_timezone": "Africa/Casablanca", "successful_direct_manual_command_count": 1,
    }]}
    manifest = {"approved_session_ids": ["A-01"], "approved_command_count": 1}
    start, query_end, metadata = _approved_outer_query_window(config, payload, manifest)
    assert start == datetime(2026, 9, 15, 13, 20, 11, tzinfo=timezone.utc)
    assert query_end == datetime(2026, 9, 15, 13, 20, 12, tzinfo=timezone.utc)
    assert metadata["configured_end"] == "2026-09-15T10:33:34Z"
    assert metadata["maximum_approved_end_exclusive"] == "2026-09-15T13:20:12+00:00"


def test_authoritative_outer_window_fails_closed_when_approved_interval_is_missing():
    payload = {"subgroups": [{
        "subgroup_id": "A-01", "parent_group": "A", "local_date": "2026-09-15",
        "local_start_time": "14:20:11", "local_end_time": "14:20:11",
        "successful_direct_manual_command_count": 1,
    }]}
    manifest = {"approved_session_ids": ["A-01"], "approved_command_count": 1}
    with pytest.raises(ApprovedSnapshotError, match="APPROVED_SCOPE_OUTER_WINDOW_INCOMPLETE"):
        _approved_outer_query_window(PipelineConfig(), payload, manifest)


def test_consecutive_reviewed_seconds_remain_separate_and_one_row_cannot_map_twice():
    entry = {
        "property_id": 4, "device_id": 10, "controller_node_id": 4,
        "capability_code": "SET_POSITION",
        "from_utc": "2026-08-26T23:55:20.085289Z",
        "to_utc": "2026-09-15T10:33:34.612511Z",
    }
    base = datetime(2026, 8, 28, 19, 27, 34, 999999,
                    tzinfo=ZoneInfo("Africa/Casablanca"))

    def command(command_id: int, local: datetime) -> _Command:
        return _Command(
            command_id=command_id, property_id=4, room_id=1, device_id=10,
            controller_node_id=4, device_name="Curtain", device_type="CURTAIN",
            capability="SET_POSITION", normalized_action="SET_POSITION",
            normalized_value="50", requested_at_utc=local.astimezone(timezone.utc),
            local_datetime=local, local_date=local.date(),
            property_timezone="Africa/Casablanca", request_id_pattern=False,
            data_environment="UNKNOWN", physical_source="UNKNOWN",
            controller_type="RASPBERRY_PI", controller_physical_source="SIMULATOR",
        )

    first = command(9201, base)
    second = command(9202, base.replace(second=35, microsecond=1))
    first_scope = {"local_date": "2026-08-28", "local_start_time": "19:27:34", "local_end_time": "19:27:34",
                   "property_timezone": "Africa/Casablanca", "action_value_distribution": {"SET_POSITION=50": 1}}
    second_scope = {"local_date": "2026-08-28", "local_start_time": "19:27:35", "local_end_time": "19:27:35",
                    "property_timezone": "Africa/Casablanca", "action_value_distribution": {"SET_POSITION=50": 1}}
    assert _command_matches(first, first_scope, entry)
    assert not _command_matches(first, second_scope, entry)
    assert not _command_matches(second, first_scope, entry)
    assert _command_matches(second, second_scope, entry)


def test_source_row_audit_is_raw_select_only_and_redacts_payload():
    sql = SOURCE_ROW_AUDIT_SQL.upper()
    assert sql.lstrip().startswith("SELECT")
    assert not any(token in sql for token in ("INSERT", "UPDATE", "DELETE", "ALTER", "DROP", "TRUNCATE"))
    row = (
        1, 10, 4, 4, 1, "LIGHT", "Light", "TURN_ON", '{"ignored":"secret"}',
        datetime(2026, 8, 28, 18, 27, 34, 812345, tzinfo=timezone.utc), "SUCCESS", 99,
        None, "request-id", "UNKNOWN", "UNKNOWN", "Africa/Casablanca", None, None, None,
        "ESP32", "REAL_CONTROLLER",
    )
    record = _raw_source_record(row)
    assert record["requested_at_utc"].microsecond == 812345
    assert "parameters" not in record
    assert "secret" not in repr(record)


def test_scope_fingerprint_collision_fails_closed_and_property_isolation_is_preserved():
    payload = json.loads((Path(__file__).parents[1] / "discovery" / "owner_behavior_timing_classification.v1.json").read_text(encoding="utf-8"))
    parent_path = Path(__file__).parents[1] / "discovery" / "owner_behavior_validation_manifest.v2.json"
    original = json.loads(parent_path.read_text(encoding="utf-8"))
    original["entries"][0]["property_id"] = 999
    altered = Path(__file__).parent / "_tmp_parent_manifest_do_not_use.json"
    try:
        altered.write_text(json.dumps(original), encoding="utf-8")
        with pytest.raises(ApprovedSnapshotError, match="REVIEW_SCOPE_FINGERPRINT_COLLISION"):
            # A duplicate session definition remains a hard failure even if a
            # caller attempts to remap its parent to another property.
            duplicate = json.loads(json.dumps(payload))
            duplicate["subgroups"].append(dict(duplicate["subgroups"][0], subgroup_id="A-duplicate"))
            build_review_scope_identity_map(duplicate, altered)
    finally:
        altered.unlink(missing_ok=True)


def test_all_approved_decisions_migrate_one_to_one_without_admitting_rejected_or_excluded():
    root = Path(__file__).parents[1]
    payload = json.loads((root / "discovery" / "owner_behavior_timing_classification.v1.json").read_text(encoding="utf-8"))
    manifest = load_approved_manifest(root / "discovery" / "owner_behavior_approved_manifest.v1.json",
                                      source_classification_path=root / "discovery" / "owner_behavior_timing_classification.v1.json")
    identities = build_review_scope_identity_map(payload, root / "discovery" / "owner_behavior_validation_manifest.v2.json")
    approved = set(manifest["approved_session_ids"])
    rejected = set(manifest["rejected_session_ids"])
    excluded = set(manifest["excluded_session_ids"])
    assert len(identities) == 291
    assert len({value["review_scope_fingerprint"] for value in identities.values()}) == 291
    assert len(approved) == 264
    assert sum(int(next(item for item in payload["subgroups"] if item["subgroup_id"] == subgroup)["successful_direct_manual_command_count"])
               for subgroup in approved) == 372
    assert approved.isdisjoint(rejected | excluded)
    assert {value["identity_quality"] for value in identities.values()} == {"LEGACY_METADATA_SCOPE"}


def test_legacy_audit_root_cause_categories_are_bounded_and_safe():
    session = {
        "property_timezone": "Africa/Casablanca", "local_date": "2026-08-28",
        "local_start_time": "19:27:34", "action_value_distribution": {"SET_POSITION=50": 1},
    }
    entry = {"property_id": 4, "device_id": 10, "controller_node_id": 4,
             "capability_code": "SET_POSITION"}
    local = datetime(2026, 8, 28, 19, 27, 34, 500000, tzinfo=ZoneInfo("Africa/Casablanca"))
    command = _Command(
        command_id=9002, property_id=4, room_id=1, device_id=10, controller_node_id=4,
        device_name="Curtain", device_type="CURTAIN", capability="SET_POSITION",
        normalized_action="SET_POSITION", normalized_value="50",
        requested_at_utc=local.astimezone(timezone.utc), local_datetime=local,
        local_date=date(2026, 8, 28), property_timezone="Africa/Casablanca",
        request_id_pattern=False, data_environment="UNKNOWN", physical_source="UNKNOWN",
        controller_type="RASPBERRY_PI", controller_physical_source="SIMULATOR",
    )
    category, detail = _legacy_nearby_diagnosis(session, entry, [command], window_seconds=2)
    assert category == "SUBSECOND_BOUNDARY"
    assert detail["candidate_count"] == 1
    assert "command_id" not in json.dumps(detail)

    wrong_action = command.__class__(**{**command.__dict__, "normalized_value": "40"})
    category, _ = _legacy_nearby_diagnosis(session, entry, [wrong_action], window_seconds=2)
    assert category == "ACTION_NORMALIZATION"
    wrong_property = command.__class__(**{**command.__dict__, "property_id": 5})
    category, _ = _legacy_nearby_diagnosis(session, entry, [wrong_property], window_seconds=2)
    assert category == "PROPERTY_SCOPE_MISMATCH"
    category, _ = _legacy_nearby_diagnosis(session, entry, [], window_seconds=2)
    assert category == "SOURCE_ROW_MISSING"
    bad_timezone = {**session, "property_timezone": "Not/AZone"}
    category, _ = _legacy_nearby_diagnosis(bad_timezone, entry, [command], window_seconds=2)
    assert category == "TIMEZONE_CONVERSION"


def test_legacy_classification_hydrates_action_distribution_and_timezone_without_changing_identity():
    root = Path(__file__).parents[1]
    classification_path = root / "discovery" / "owner_behavior_timing_classification.v1.json"
    parent_path = root / "discovery" / "owner_behavior_validation_manifest.v2.json"
    raw = json.loads(classification_path.read_text(encoding="utf-8"))
    before = build_review_scope_identity_map(raw, parent_path)["A-02"]["review_scope_fingerprint"]
    hydrated = hydrate_legacy_review_metadata(raw, classification_path)
    a02 = next(item for item in hydrated["subgroups"] if item["subgroup_id"] == "A-02")
    assert a02["action_value_distribution"] == {"SET_POSITION=50": 1}
    assert a02["property_timezone"] == "Africa/Casablanca"
    assert build_review_scope_identity_map(raw, parent_path)["A-02"]["review_scope_fingerprint"] == before


def test_legacy_metadata_hydration_fails_closed_when_source_session_is_missing(tmp_path: Path):
    classification = tmp_path / "classification.json"
    classification.write_text(json.dumps({
        "source_review_artifact": "review.json",
        "subgroups": [{"subgroup_id": "A-01"}],
    }), encoding="utf-8")
    (tmp_path / "review.json").write_text(json.dumps({"subgroups": []}), encoding="utf-8")
    with pytest.raises(ApprovedSnapshotError, match="LEGACY_REVIEW_METADATA_MISSING"):
        hydrate_legacy_review_metadata(json.loads(classification.read_text()), classification)
