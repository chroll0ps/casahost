from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from casahost_ml.extraction.owner_behavior_incremental import (
    build_incremental_manifest,
    derive_incremental_boundary,
    filter_new_commands,
    merge_snapshot_events,
    prepare_incremental_review,
    write_immutable_json,
)
from casahost_ml.extraction.owner_behavior_sessions import _Command
from casahost_ml.extraction.review_identity import command_fingerprint


def _command(command_id: int, when: datetime) -> _Command:
    local = when.astimezone(ZoneInfo("Africa/Casablanca"))
    return _Command(
        command_id=command_id, property_id=4, room_id=1, device_id=10,
        controller_node_id=4, device_name="Curtain", device_type="CURTAIN",
        capability="SET_POSITION", normalized_action="SET_POSITION",
        normalized_value="50", requested_at_utc=when,
        local_datetime=local, local_date=local.date(),
        property_timezone="Africa/Casablanca", request_id_pattern=False,
        data_environment="DEVELOPMENT", physical_source="UNKNOWN",
        controller_type="RASPBERRY_PI", controller_physical_source="SIMULATOR",
    )


def test_incremental_boundary_is_latest_and_strict_with_deterministic_overlap(tmp_path: Path):
    metadata = tmp_path / "v1.metadata.json"
    metadata.write_text(json.dumps({"latest_event": "2026-09-15T14:20:11.020450Z"}), encoding="utf-8")
    review = tmp_path / "review.json"
    review.write_text(json.dumps({"entries": [{"to_utc": "2026-09-15T14:20:12Z"}]}), encoding="utf-8")
    boundary = derive_incremental_boundary(metadata, review, overlap_seconds=30)
    assert boundary.latest_event_utc == datetime(2026, 9, 15, 14, 20, 12, tzinfo=timezone.utc)
    assert boundary.query_start_utc == datetime(2026, 9, 15, 14, 19, 42, tzinfo=timezone.utc)


def test_incremental_filter_deduplicates_by_command_fingerprint_not_ordinal():
    boundary = derive_incremental_boundary(
        Path(__file__).parents[1] / "snapshots" / "owner_behavior_validation_v1.metadata.json"
    )
    old = _command(1, boundary.latest_event_utc)
    new = _command(2, boundary.latest_event_utc.replace(microsecond=boundary.latest_event_utc.microsecond + 1))
    assert filter_new_commands([old, new], boundary) == [new]
    assert filter_new_commands([new], boundary, {command_fingerprint(new)}) == []


def test_incremental_review_requires_explicit_decisions_and_manifest_preserves_predecessor(tmp_path: Path):
    review = {
        "content_sha256": "a" * 64,
        "subgroups": [{
            "stable_session_id": "b" * 64,
            "successful_direct_manual_command_count": 3,
            "property_id_pseudo": "property-x",
            "reviewed_command_fingerprints": ["c" * 64],
        }],
    }
    prepared = prepare_incremental_review(review, version=2)
    assert prepared["approval_required"] is True
    assert prepared["subgroups"][0]["owner_decision"] == "REQUIRED"
    previous = tmp_path / "previous.json"
    previous.write_text(json.dumps({
        "approved_session_ids": ["old"], "rejected_session_ids": [],
        "excluded_session_ids": [], "approved_command_count": 372,
    }), encoding="utf-8")
    manifest = build_incremental_manifest(
        prepared, {"b" * 64: "APPROVE"},
        previous_manifest_path=previous, output_version=2,
    )
    assert manifest["previous_manifest_checksum"]
    assert manifest["approved_command_count"] == 375
    assert manifest["approved_session_ids"] == ["b" * 64, "old"]
    assert manifest["operational_database_modified"] is False


def test_incremental_manifest_rejects_incomplete_or_conflicting_decisions(tmp_path: Path):
    review = {"subgroups": [{"stable_session_id": "a" * 64, "successful_direct_manual_command_count": 1}]}
    previous = tmp_path / "previous.json"
    previous.write_text(json.dumps({"approved_session_ids": ["a" * 64]}), encoding="utf-8")
    with pytest.raises(ValueError, match="CONFLICT"):
        build_incremental_manifest(
            review, {"a" * 64: "APPROVE"},
            previous_manifest_path=previous, output_version=2,
        )
    with pytest.raises(ValueError, match="INCOMPLETE"):
        build_incremental_manifest(
            {"subgroups": [
                {"stable_session_id": "a" * 64}, {"stable_session_id": "b" * 64},
            ]}, {"a" * 64: "REJECT"},
            previous_manifest_path=tmp_path / "missing.json", output_version=2,
        )


def test_replaying_same_review_is_idempotent(tmp_path: Path):
    stable_id = "a" * 64
    review = {
        "content_sha256": "b" * 64,
        "subgroups": [{
            "stable_session_id": stable_id,
            "successful_direct_manual_command_count": 1,
            "property_id_pseudo": "property-x",
            "reviewed_command_fingerprints": ["c" * 64],
        }],
    }
    previous = tmp_path / "previous.json"
    first = build_incremental_manifest(
        review, {stable_id: "APPROVE"},
        previous_manifest_path=tmp_path / "missing.json", output_version=2,
    )
    previous.write_text(json.dumps(first), encoding="utf-8")
    replay = build_incremental_manifest(
        review, {stable_id: "APPROVE"},
        previous_manifest_path=previous, output_version=3,
    )
    assert replay["content_sha256"] == first["content_sha256"]
    assert replay["approved_command_count"] == 1


def test_immutable_json_allows_exact_retry_but_not_overwrite(tmp_path: Path):
    path = tmp_path / "artifact.json"
    payload = {"version": 2, "operational_database_modified": False}
    write_immutable_json(payload, path)
    write_immutable_json(payload, path)
    with pytest.raises(FileExistsError):
        write_immutable_json({"version": 3}, path)


def test_incremental_merge_rejects_duplicate_event_identity(event_factory):
    previous = [event_factory(0)]
    with pytest.raises(ValueError, match="INCREMENTAL_EVENT_DUPLICATE"):
        merge_snapshot_events(previous, [event_factory(0)])


def test_incremental_merge_derives_total_without_hardcoded_row_count(event_factory):
    previous = [event_factory(day) for day in range(3)]
    new = [event_factory(3)]
    merged, added = merge_snapshot_events(previous, new)
    assert len(merged) == 4
    assert added == 1
