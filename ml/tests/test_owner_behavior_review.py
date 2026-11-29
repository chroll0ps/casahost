from datetime import datetime, timezone

import pytest

from casahost_ml.extraction.owner_behavior_approval import (
    OwnerBehaviorApproval,
    build_owner_behavior_manifest,
)
from casahost_ml.extraction.owner_behavior_review import OwnerBehaviorGroupSummary, review_summary_report


def test_review_summary_is_safe_and_scope_is_bounded():
    summary = OwnerBehaviorGroupSummary(
        group_id="rev_abc",
        property_id_pseudo="pro_abc",
        room_id_pseudo=None,
        device_id_pseudo="dev_abc",
        device_name="Bedroom Light",
        device_type="LIGHT",
        capability="TURN_ON",
        first_requested_at_utc=datetime(2026, 9, 2, 18, 0, tzinfo=timezone.utc),
        last_requested_at_utc=datetime(2026, 9, 8, 18, 0, tzinfo=timezone.utc),
        property_id=1,
        device_id=2,
        controller_node_id=3,
        capability_code="TURN_ON",
    )
    public = summary.public_dict()
    assert "property_id" not in public
    assert "device_id" not in public
    scope = summary.manifest_scope()
    assert scope["property_id"] == 1
    assert scope["from_utc"].endswith("Z")
    assert scope["to_utc"].endswith("Z")


def test_review_report_requires_human_approval():
    payload = review_summary_report([])
    assert payload["approval_required"] is True
    assert payload["manifest_status"] == "PENDING_REVIEW"


def test_attestation_creates_bounded_non_production_manifest():
    summary = OwnerBehaviorGroupSummary(
        group_id="rev_abc", property_id_pseudo="pro_abc", device_id_pseudo="dev_abc",
        device_name="Bedroom Light", device_type="LIGHT", capability="TURN_ON",
        first_requested_at_utc=datetime(2026, 9, 2, 18, 0, tzinfo=timezone.utc),
        last_requested_at_utc=datetime(2026, 9, 8, 18, 0, tzinfo=timezone.utc),
        property_id=1, device_id=2, controller_node_id=3, capability_code="TURN_ON",
        controller_physical_source="SIMULATOR",
    )
    manifest = build_owner_behavior_manifest(
        [summary],
        [OwnerBehaviorApproval(group_id="rev_abc",
                               review_classification="APPROVED_OWNER_BEHAVIOR",
                               review_reason="Owner attested manual app use.")],
        source_schema_version="29",
        created_at_utc=datetime(2026, 9, 15, tzinfo=timezone.utc),
    )
    assert manifest.review_status == "APPROVED"
    assert manifest.entries[0].approval_type == "OWNER_ATTESTED_OFFLINE_RESEARCH"
    assert manifest.entries[0].approved_physical_source == "SIMULATOR"
    assert manifest.content_sha256 == manifest.computed_sha256()


def test_partial_attestation_must_stay_inside_group_window():
    summary = OwnerBehaviorGroupSummary(
        group_id="rev_abc", property_id_pseudo="pro_abc", device_id_pseudo="dev_abc",
        device_name="Bedroom Light", device_type="LIGHT", capability="TURN_ON",
        first_requested_at_utc=datetime(2026, 9, 2, 18, 0, tzinfo=timezone.utc),
        last_requested_at_utc=datetime(2026, 9, 8, 18, 0, tzinfo=timezone.utc),
        property_id=1, device_id=2, controller_node_id=3, capability_code="TURN_ON",
    )
    with pytest.raises(ValueError, match="inside"):
        build_owner_behavior_manifest(
            [summary],
            [OwnerBehaviorApproval(group_id="rev_abc",
                                   review_classification="APPROVED_OWNER_BEHAVIOR",
                                   from_utc=datetime(2026, 9, 1, tzinfo=timezone.utc),
                                   review_reason="too broad")],
            source_schema_version="29",
            created_at_utc=datetime(2026, 9, 15, tzinfo=timezone.utc),
        )


def test_unresolved_group_review_stays_pending():
    summary = OwnerBehaviorGroupSummary(
        group_id="rev_abc", property_id_pseudo="pro_abc", device_id_pseudo="dev_abc",
        device_name="Bedroom Light", device_type="LIGHT", capability="TURN_ON",
        first_requested_at_utc=datetime(2026, 9, 2, 18, 0, tzinfo=timezone.utc),
        last_requested_at_utc=datetime(2026, 9, 8, 18, 0, tzinfo=timezone.utc),
        property_id=1, device_id=2, controller_node_id=3, capability_code="TURN_ON",
    )
    manifest = build_owner_behavior_manifest(
        [summary],
        [OwnerBehaviorApproval(group_id="rev_abc",
                               review_classification="AMBIGUOUS",
                               review_reason="Awaiting explicit attestation.")],
        source_schema_version="29",
        created_at_utc=datetime(2026, 9, 15, tzinfo=timezone.utc),
    )
    assert manifest.review_status == "PENDING_REVIEW"
    assert manifest.approved_entries() == []
