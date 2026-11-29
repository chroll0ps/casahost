from __future__ import annotations

"""Reviewed, bounded admission of pre-V29 rows for offline validation only.

The manifest is deliberately an ML-side artifact.  It never changes
operational PostgreSQL provenance and it can never be used by production
extraction.  Empty manifests are valid and represent a pending review.
"""

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class LegacyManifestEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    property_id: int = Field(gt=0)
    device_id: int = Field(gt=0)
    controller_node_id: int = Field(gt=0)
    from_utc: datetime
    to_utc: datetime
    approved_data_environment: Literal["DEVELOPMENT"]
    approved_physical_source: Literal["REAL_CONTROLLER"]
    review_status: Literal["APPROVED"] = "APPROVED"
    review_reason: str = Field(min_length=1, max_length=500)

    @model_validator(mode="after")
    def validate_scope(self) -> "LegacyManifestEntry":
        if self.from_utc.tzinfo is None or self.from_utc.utcoffset() is None:
            raise ValueError("from_utc must be timezone-aware")
        if self.to_utc.tzinfo is None or self.to_utc.utcoffset() is None:
            raise ValueError("to_utc must be timezone-aware")
        if self.to_utc <= self.from_utc:
            raise ValueError("manifest scope must have a positive time window")
        return self

    def matches(self, property_id: int, device_id: int, controller_node_id: int | None,
                requested_at: datetime) -> bool:
        if controller_node_id is None:
            return False
        instant = requested_at.astimezone(timezone.utc)
        return (
            self.property_id == property_id
            and self.device_id == device_id
            and self.controller_node_id == controller_node_id
            and self.from_utc.astimezone(timezone.utc) <= instant < self.to_utc.astimezone(timezone.utc)
        )


class LegacyValidationManifest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    manifest_version: str = Field(pattern=r"^legacy-validation-v[0-9]+$")
    source_schema_version: str = Field(min_length=1, max_length=32)
    validation_mode: Literal["CONTROLLED_VALIDATION_LEGACY"]
    review_status: Literal["PENDING_REVIEW", "APPROVED"]
    created_at_utc: datetime
    entries: list[LegacyManifestEntry] = Field(default_factory=list, max_length=500)
    content_sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")

    @model_validator(mode="after")
    def validate_manifest(self) -> "LegacyValidationManifest":
        if self.created_at_utc.tzinfo is None or self.created_at_utc.utcoffset() is None:
            raise ValueError("created_at_utc must be timezone-aware")
        if self.review_status == "APPROVED" and not self.entries:
            raise ValueError("an approved manifest must contain bounded entries")
        scopes = [
            (entry.property_id, entry.device_id, entry.controller_node_id,
             entry.from_utc.astimezone(timezone.utc), entry.to_utc.astimezone(timezone.utc))
            for entry in self.entries
        ]
        for index, left in enumerate(scopes):
            for right in scopes[index + 1:]:
                if left[:3] == right[:3] and left[3] < right[4] and right[3] < left[4]:
                    raise ValueError("overlapping manifest scopes are ambiguous")
        return self

    def approved_entries(self) -> list[LegacyManifestEntry]:
        return self.entries if self.review_status == "APPROVED" else []

    def matching_entry(self, property_id: int, device_id: int, controller_node_id: int | None,
                       requested_at: datetime) -> LegacyManifestEntry | None:
        return next((entry for entry in self.approved_entries()
                     if entry.matches(property_id, device_id, controller_node_id, requested_at)), None)

    def canonical_payload(self) -> dict:
        payload = self.model_dump(mode="json", exclude={"content_sha256"})
        payload["entries"] = [entry.model_dump(mode="json") for entry in self.entries]
        return payload

    def computed_sha256(self) -> str:
        encoded = json.dumps(self.canonical_payload(), sort_keys=True, separators=(",", ":")).encode()
        return hashlib.sha256(encoded).hexdigest()


def load_legacy_manifest(path: Path) -> LegacyValidationManifest:
    manifest = LegacyValidationManifest.model_validate_json(path.read_text(encoding="utf-8"))
    if manifest.content_sha256 and manifest.content_sha256 != manifest.computed_sha256():
        raise ValueError("legacy validation manifest checksum mismatch")
    return manifest
