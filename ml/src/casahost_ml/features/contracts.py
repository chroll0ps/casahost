from __future__ import annotations

"""Versioned contracts for the M10 feature platform.

The contracts in this module are deliberately independent from the Spring
operational schema.  They describe immutable, property-scoped offline
artifacts only.
"""

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

import pyarrow as pa
from pydantic import BaseModel, ConfigDict, Field, field_validator


NEXT_ACTION_FEATURE_VERSION = "next_action_features_v1"
SCHEDULE_FEATURE_VERSION = "schedule_opportunity_features_v1"
FEATURE_SCHEMA_VERSION = "m10_feature_contracts_schema_v1"


def _large_string(name: str, *, nullable: bool = True) -> pa.Field:
    return pa.field(name, pa.large_string(), nullable=nullable)


def next_action_arrow_schema() -> pa.Schema:
    """Explicit Arrow schema for next-action training examples."""
    return pa.schema([
        _large_string("feature_row_id", nullable=False),
        _large_string("property_id_pseudo", nullable=False),
        _large_string("room_id_pseudo"),
        _large_string("observation_timezone", nullable=False),
        pa.field("observation_cutoff_utc", pa.timestamp("us", tz="UTC"), nullable=False),
        pa.field("observation_local_date", pa.date32(), nullable=False),
        _large_string("observation_local_time", nullable=False),
        pa.field("local_hour", pa.int64(), nullable=False),
        pa.field("hour_sin", pa.float64(), nullable=False),
        pa.field("hour_cos", pa.float64(), nullable=False),
        pa.field("day_of_week", pa.int64(), nullable=False),
        pa.field("dow_sin", pa.float64(), nullable=False),
        pa.field("dow_cos", pa.float64(), nullable=False),
        pa.field("is_weekend", pa.bool_(), nullable=False),
        _large_string("previous_device_id_pseudo"),
        _large_string("previous_device_type"),
        _large_string("previous_capability"),
        _large_string("previous_normalized_action"),
        _large_string("previous_normalized_value"),
        pa.field("minutes_since_previous_action", pa.float64(), nullable=True),
        pa.field("minutes_since_same_action", pa.float64(), nullable=True),
        pa.field("same_action_count_1d", pa.int64(), nullable=False),
        pa.field("same_action_count_7d", pa.int64(), nullable=False),
        pa.field("same_action_count_30d", pa.int64(), nullable=False),
        pa.field("device_action_count_1d", pa.int64(), nullable=False),
        pa.field("device_action_count_7d", pa.int64(), nullable=False),
        pa.field("distinct_days_same_action_7d", pa.int64(), nullable=False),
        pa.field("distinct_days_same_action_30d", pa.int64(), nullable=False),
        pa.field("recent_same_action_frequency", pa.float64(), nullable=False),
        pa.field("same_action_recency_minutes", pa.float64(), nullable=True),
        pa.field("same_device_recency_minutes", pa.float64(), nullable=True),
        _large_string("target_event_id", nullable=False),
        _large_string("target_next_device_id_pseudo", nullable=False),
        _large_string("target_next_device_type", nullable=False),
        _large_string("target_next_capability", nullable=False),
        _large_string("target_next_normalized_action", nullable=False),
        _large_string("target_next_normalized_value"),
        pa.field("target_minutes_until_next_action", pa.float64(), nullable=False),
    ])


def schedule_opportunity_arrow_schema() -> pa.Schema:
    """Explicit Arrow schema for schedule-opportunity candidates."""
    return pa.schema([
        _large_string("feature_row_id", nullable=False),
        _large_string("property_id_pseudo", nullable=False),
        _large_string("room_id_pseudo"),
        _large_string("device_id_pseudo", nullable=False),
        _large_string("capability", nullable=False),
        _large_string("normalized_action", nullable=False),
        _large_string("normalized_value"),
        _large_string("property_timezone", nullable=False),
        pa.field("occurrence_count", pa.int64(), nullable=False),
        pa.field("distinct_local_days", pa.int64(), nullable=False),
        _large_string("representative_local_time", nullable=False),
        pa.field("circular_time_dispersion_minutes", pa.float64(), nullable=False),
        pa.field("occurrence_ratio", pa.float64(), nullable=False),
        pa.field("days_since_last_occurrence", pa.int64(), nullable=False),
        pa.field("recent_occurrence_count", pa.int64(), nullable=False),
        pa.field("weekday_consistency", pa.float64(), nullable=False),
        pa.field("weekend_consistency", pa.float64(), nullable=False),
        pa.field("recent_vs_historical_frequency", pa.float64(), nullable=False),
        pa.field("routine_strength", pa.float64(), nullable=False),
        pa.field("observation_window_days", pa.int64(), nullable=False),
        _large_string("eligibility_state", nullable=False),
        _large_string("abstention_reason"),
        _large_string("recommendation_target", nullable=False),
    ])


def schema_checksum(schema: pa.Schema) -> str:
    payload = [{"name": field.name, "type": str(field.type), "nullable": field.nullable}
               for field in schema]
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


class FeatureManifest(BaseModel):
    """Sidecar metadata for one immutable property feature artifact."""

    model_config = ConfigDict(extra="forbid")

    feature_family: Literal["NEXT_ACTION", "SCHEDULE_OPPORTUNITY"]
    feature_version: str = Field(min_length=1)
    property_id_pseudo: str = Field(min_length=1)
    source_dataset_version: str = Field(min_length=1)
    source_snapshot_checksum: str = Field(pattern=r"^[0-9a-f]{64}$")
    schema_version: str = Field(min_length=1)
    schema_checksum: str = Field(pattern=r"^[0-9a-f]{64}$")
    content_checksum: str = Field(pattern=r"^[0-9a-f]{64}$")
    row_count: int = Field(ge=0)
    observation_start: datetime | None = None
    observation_end: datetime | None = None
    created_at: datetime
    point_in_time_correct: bool
    data_policy: str = Field(min_length=1)
    validation_mode: str = Field(min_length=1)
    generation_config: dict[str, Any] = Field(default_factory=dict)

    @field_validator("created_at", "observation_start", "observation_end")
    @classmethod
    def timezone_required(cls, value: datetime | None) -> datetime | None:
        if value is not None and (value.tzinfo is None or value.utcoffset() is None):
            raise ValueError("feature manifest timestamps must be timezone-aware")
        return value


def canonical_manifest_dict(manifest: FeatureManifest) -> dict[str, Any]:
    return json.loads(manifest.model_dump_json())


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def stable_id(*parts: object) -> str:
    """A row identity that never depends on dataframe ordering."""
    value = "|".join("" if part is None else str(part) for part in parts)
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:32]


def source_checksum(snapshot: Path, metadata: dict[str, Any]) -> str:
    value = metadata.get("content_sha256") or metadata.get("source_snapshot_checksum")
    if isinstance(value, str) and len(value) == 64:
        return value
    return hashlib.sha256(snapshot.read_bytes()).hexdigest()
