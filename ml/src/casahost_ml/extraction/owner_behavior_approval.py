from __future__ import annotations

"""Turn explicit human attestations into a bounded offline manifest."""

from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from casahost_ml.extraction.owner_behavior_manifest import (
    OwnerBehaviorReviewEntry,
    OwnerBehaviorValidationManifest,
)
from casahost_ml.extraction.owner_behavior_review import OwnerBehaviorGroupSummary


class OwnerBehaviorApproval(BaseModel):
    """A reviewer response tied to one generated group, never a wildcard."""

    model_config = ConfigDict(extra="forbid")

    group_id: str = Field(min_length=1, max_length=128)
    review_classification: Literal[
        "APPROVED_OWNER_BEHAVIOR", "REJECTED_TEST_OR_AUTOMATED", "AMBIGUOUS"
    ]
    from_utc: datetime | None = None
    to_utc: datetime | None = None
    capability_code: str | None = Field(default=None, min_length=1, max_length=64)
    approved_physical_source: Literal["SIMULATOR", "REAL_CONTROLLER"] | None = None
    review_reason: str = Field(min_length=1, max_length=500)
    excluded_command_ids: list[int] = Field(default_factory=list, max_length=10_000)


def _utc(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("approval timestamps must be timezone-aware")
    return value.astimezone(timezone.utc)


def build_owner_behavior_manifest(
    summaries: list[OwnerBehaviorGroupSummary],
    approvals: list[OwnerBehaviorApproval],
    *,
    source_schema_version: str,
    created_at_utc: datetime,
    manifest_version: str = "owner-behavior-validation-v2",
) -> OwnerBehaviorValidationManifest:
    """Build a checked, bounded manifest from explicit group approvals.

    Every approval must resolve to a currently generated group.  Date ranges
    are checked against the group's observed bounds, so a reviewer cannot
    accidentally approve an unbounded all-history wildcard.
    """
    by_group = {summary.group_id: summary for summary in summaries}
    entries: list[OwnerBehaviorReviewEntry] = []
    for approval in approvals:
        summary = by_group.get(approval.group_id)
        if summary is None:
            raise ValueError(f"approval references unknown review group: {approval.group_id}")
        start = (_utc(approval.from_utc) if approval.from_utc else
                 _utc(summary.first_requested_at_utc) if summary.first_requested_at_utc else None)
        last = (_utc(summary.last_requested_at_utc)
                if summary.last_requested_at_utc else None)
        end = (_utc(approval.to_utc) if approval.to_utc else
               last + timedelta(microseconds=1) if last else None)
        if start is None or end is None:
            raise ValueError("approval requires a group with timestamps")
        # Explicit scopes must remain inside the generated evidence window.
        first = _utc(summary.first_requested_at_utc) if summary.first_requested_at_utc else None
        # An explicitly bounded partial approval may cover any sub-window of
        # the evidence.  The default full-group window ends one microsecond
        # after the last observed event.
        if first is None or last is None or start < first or end <= start or end > last + timedelta(microseconds=1):
            raise ValueError("approval scope must remain inside the generated group window")
        capability = (approval.capability_code or summary.capability_code).strip().upper()
        observed_source = summary.controller_physical_source.upper()
        approved_source = approval.approved_physical_source
        if approved_source is None:
            if observed_source not in {"SIMULATOR", "REAL_CONTROLLER"}:
                if approval.review_classification == "APPROVED_OWNER_BEHAVIOR":
                    raise ValueError("unknown physical source requires an explicit review value")
                approved_source = "UNKNOWN"
            else:
                approved_source = observed_source
        entries.append(OwnerBehaviorReviewEntry(
            property_id=summary.property_id,
            device_id=summary.device_id,
            controller_node_id=summary.controller_node_id,
            capability_code=capability,
            from_utc=start,
            to_utc=end,
            review_classification=approval.review_classification,
            approved_data_environment="DEVELOPMENT",
            approved_physical_source=approved_source,
            approval_type="OWNER_ATTESTED_OFFLINE_RESEARCH",
            excluded_command_ids=approval.excluded_command_ids,
            review_reason=approval.review_reason,
        ))
    status = ("APPROVED" if any(entry.review_classification == "APPROVED_OWNER_BEHAVIOR"
                                 for entry in entries) else "PENDING_REVIEW")
    manifest = OwnerBehaviorValidationManifest(
        manifest_version=manifest_version,
        source_schema_version=source_schema_version,
        validation_mode="OWNER_BEHAVIOR_VALIDATION",
        review_status=status,
        created_at_utc=_utc(created_at_utc),
        entries=entries,
    )
    return manifest.model_copy(update={"content_sha256": manifest.computed_sha256()})


def write_owner_behavior_manifest(manifest: OwnerBehaviorValidationManifest, path: Path) -> None:
    """Persist only the offline manifest; never write to PostgreSQL."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(manifest.model_dump_json(indent=2) + "\n", encoding="utf-8")


def approval_document_payload(approvals: list[OwnerBehaviorApproval]) -> dict[str, Any]:
    return {
        "approval_type": "OWNER_ATTESTED_OFFLINE_RESEARCH",
        "approval_count": len(approvals),
        "approvals": [approval.model_dump(mode="json") for approval in approvals],
    }
