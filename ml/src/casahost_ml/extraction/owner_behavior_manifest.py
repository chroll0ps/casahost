from __future__ import annotations

"""Explicit, bounded review of historical Owner interaction evidence.

This artifact is intentionally ML-side only.  It never rewrites operational
DeviceCommand provenance and it is rejected by production extraction.
"""

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


ReviewClassification = Literal[
    "APPROVED_OWNER_BEHAVIOR",
    "REJECTED_TEST_OR_AUTOMATED",
    "AMBIGUOUS",
]

ApprovalType = Literal["OWNER_ATTESTED_OFFLINE_RESEARCH"]


class OwnerBehaviorReviewEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    property_id: int = Field(gt=0)
    device_id: int = Field(gt=0)
    controller_node_id: int = Field(gt=0)
    capability_code: str | None = Field(default=None, min_length=1, max_length=64)
    from_utc: datetime
    to_utc: datetime
    review_classification: ReviewClassification
    approved_data_environment: Literal["DEVELOPMENT"] = "DEVELOPMENT"
    approved_physical_source: Literal["SIMULATOR", "REAL_CONTROLLER", "UNKNOWN"] = "UNKNOWN"
    approval_type: ApprovalType = "OWNER_ATTESTED_OFFLINE_RESEARCH"
    excluded_command_ids: list[int] = Field(default_factory=list, max_length=10_000)
    review_reason: str = Field(min_length=1, max_length=500)

    @model_validator(mode="after")
    def validate_scope(self) -> "OwnerBehaviorReviewEntry":
        for value in (self.from_utc, self.to_utc):
            if value.tzinfo is None or value.utcoffset() is None:
                raise ValueError("review scope timestamps must be timezone-aware")
        if self.to_utc <= self.from_utc:
            raise ValueError("review scope must have a positive time window")
        if self.capability_code:
            self.capability_code = self.capability_code.strip().upper()
        if any(command_id <= 0 for command_id in self.excluded_command_ids):
            raise ValueError("excluded command ids must be positive")
        if self.review_classification != "APPROVED_OWNER_BEHAVIOR":
            # Classification is still retained as an auditable review record,
            # but only approved entries can ever admit a dataset row.
            self.approved_data_environment = "DEVELOPMENT"
        elif self.approved_physical_source == "UNKNOWN":
            raise ValueError("approved Owner behavior requires a known physical source")
        return self

    def matches(self, property_id: int, device_id: int, controller_node_id: int | None,
                capability_code: str, requested_at: datetime, command_id: int | None = None) -> bool:
        if controller_node_id is None or self.review_classification != "APPROVED_OWNER_BEHAVIOR":
            return False
        if command_id is not None and command_id in self.excluded_command_ids:
            return False
        instant = requested_at.astimezone(timezone.utc)
        return (
            self.property_id == property_id
            and self.device_id == device_id
            and self.controller_node_id == controller_node_id
            and (self.capability_code is None or self.capability_code == capability_code.upper())
            and self.from_utc.astimezone(timezone.utc) <= instant < self.to_utc.astimezone(timezone.utc)
        )


class OwnerBehaviorValidationManifest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    manifest_version: str = Field(pattern=r"^owner-behavior-validation-v[0-9]+$")
    source_schema_version: str = Field(min_length=1, max_length=32)
    validation_mode: Literal["OWNER_BEHAVIOR_VALIDATION"]
    review_status: Literal["PENDING_REVIEW", "APPROVED"]
    created_at_utc: datetime
    entries: list[OwnerBehaviorReviewEntry] = Field(default_factory=list, max_length=500)
    content_sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")

    @model_validator(mode="after")
    def validate_manifest(self) -> "OwnerBehaviorValidationManifest":
        if self.created_at_utc.tzinfo is None or self.created_at_utc.utcoffset() is None:
            raise ValueError("created_at_utc must be timezone-aware")
        scopes = []
        for entry in self.entries:
            scopes.append((entry.property_id, entry.device_id, entry.controller_node_id,
                           entry.capability_code, entry.from_utc.astimezone(timezone.utc),
                           entry.to_utc.astimezone(timezone.utc)))
        for index, left in enumerate(scopes):
            for right in scopes[index + 1:]:
                same_scope = (
                    left[:3] == right[:3]
                    and (left[3] is None or right[3] is None or left[3] == right[3])
                )
                overlaps = left[4] < right[5] and right[4] < left[5]
                if same_scope and overlaps:
                    raise ValueError("overlapping owner-behavior scopes are ambiguous")
        return self

    def approved_entries(self) -> list[OwnerBehaviorReviewEntry]:
        return [entry for entry in self.entries
                if entry.review_classification == "APPROVED_OWNER_BEHAVIOR"]

    def matching_entry(self, property_id: int, device_id: int, controller_node_id: int | None,
                       capability_code: str, requested_at: datetime,
                       command_id: int | None = None) -> OwnerBehaviorReviewEntry | None:
        if self.review_status != "APPROVED":
            return None
        return next((entry for entry in self.approved_entries()
                     if entry.matches(property_id, device_id, controller_node_id,
                                      capability_code, requested_at, command_id)), None)

    def canonical_payload(self) -> dict:
        payload = self.model_dump(mode="json", exclude={"content_sha256"})
        payload["entries"] = [entry.model_dump(mode="json") for entry in self.entries]
        return payload

    def computed_sha256(self) -> str:
        encoded = json.dumps(self.canonical_payload(), sort_keys=True,
                             separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(encoded).hexdigest()


def load_owner_behavior_manifest(path: Path) -> OwnerBehaviorValidationManifest:
    manifest = OwnerBehaviorValidationManifest.model_validate_json(
        path.read_text(encoding="utf-8"))
    if manifest.content_sha256 and manifest.content_sha256 != manifest.computed_sha256():
        raise ValueError("owner behavior manifest checksum mismatch")
    return manifest
