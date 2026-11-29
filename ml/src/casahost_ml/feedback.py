from __future__ import annotations

"""M10-R11 Owner-feedback contracts and read-only dataset tooling.

This module deliberately has no operational write path.  It extracts immutable
feedback facts, derives point-in-time learning examples, and records readiness
without training or activating a model.
"""

import hashlib
import json
import os
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from casahost_ml.config import PipelineConfig
from casahost_ml.extraction.postgres import _connect, _schema_inventory
from casahost_ml.extraction.pseudonymize import pseudonym
from casahost_ml.api.metrics import (
    FEEDBACK_EVENTS as FEEDBACK_EVENT_METRIC,
    FEEDBACK_LABELS as FEEDBACK_LABEL_METRIC,
    FEEDBACK_SNAPSHOT_BUILDS as FEEDBACK_SNAPSHOT_METRIC,
    FEEDBACK_SNAPSHOT_FAILURES as FEEDBACK_SNAPSHOT_FAILURE_METRIC,
)


FEEDBACK_SCHEMA_VERSION = "recommendation_feedback_events_schema_v1"
LABEL_POLICY_VERSION = "recommendation_feedback_label_policy_v1"
FEATURE_CONTRACT_VERSION = "recommendation_ranking_features_v1"
READINESS_POLICY_VERSION = "RECOMMENDATION_FEEDBACK_MODEL_READINESS_V1"
UTILITY_RANKER_MODEL_FAMILY = "PerPropertyRecommendationUtilityRankerV1"
FEEDBACK_EVENTS = {"PRESENTED", "ACCEPTED", "DISMISSED", "EXPIRED", "SUPERSEDED", "IGNORED"}
POSITIVE_EVENT = "ACCEPTED"
NEGATIVE_EVENT = "DISMISSED"
UNLABELED_EVENTS = {"PRESENTED", "EXPIRED", "SUPERSEDED", "IGNORED"}

# These are intentionally conservative policy defaults, not R10 thresholds and
# not production-qualified values.  They prevent a model from being trained on
# a handful of anecdotes while allowing a future policy review to version them.
READINESS_DEFAULTS: dict[str, int] = {
    "minimum_presented_examples": 50,
    "minimum_positive_labels": 20,
    "minimum_negative_labels": 20,
    "minimum_observation_periods": 2,
    "minimum_distinct_days": 14,
}


def label_for_event(event_type: str) -> Literal["POSITIVE", "NEGATIVE", "UNLABELED"]:
    normalized = str(event_type).upper()
    if normalized == POSITIVE_EVENT:
        return "POSITIVE"
    if normalized == NEGATIVE_EVENT:
        return "NEGATIVE"
    if normalized in UNLABELED_EVENTS:
        return "UNLABELED"
    raise ValueError("FEEDBACK_EVENT_TYPE_UNSUPPORTED")


def _aware(value: datetime | None, *, required: bool = True) -> datetime | None:
    if value is None:
        if required:
            raise ValueError("FEEDBACK_TIMESTAMP_MISSING")
        return None
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("FEEDBACK_TIMESTAMP_NOT_TIMEZONE_AWARE")
    return value.astimezone(timezone.utc)


class FeedbackSnapshotEvent(BaseModel):
    """Privacy-safe, versioned row exported to the immutable feedback snapshot."""

    model_config = ConfigDict(extra="forbid")

    feedback_event_id: str = Field(min_length=1, max_length=128)
    property_id_pseudo: str = Field(min_length=1, max_length=128)
    recommendation_id_pseudo: str = Field(min_length=1, max_length=128)
    semantic_fingerprint: str = Field(min_length=1, max_length=128)
    recommendation_type: str = Field(min_length=1, max_length=40)
    source_model_family: str = Field(min_length=1, max_length=100)
    source_model_version: str = Field(min_length=1, max_length=120)
    source_feature_version: str | None = Field(default=None, max_length=120)
    source_policy_version: str | None = Field(default=None, max_length=120)
    generated_at_utc: datetime
    presented_at_utc: datetime | None = None
    feedback_at_utc: datetime
    feedback_event_type: str = Field(min_length=1, max_length=20)
    explicit_label: Literal["POSITIVE", "NEGATIVE", "UNLABELED"]
    data_environment: str = Field(min_length=1, max_length=20)
    validation_mode: str = Field(min_length=1, max_length=40)
    device_id_pseudo: str | None = Field(default=None, max_length=128)
    room_id_pseudo: str | None = Field(default=None, max_length=128)
    capability: str | None = Field(default=None, max_length=80)
    normalized_action: str | None = Field(default=None, max_length=80)
    normalized_value: str | None = Field(default=None, max_length=255)
    suggested_local_time: str | None = Field(default=None, max_length=32)

    @field_validator("generated_at_utc", "presented_at_utc", "feedback_at_utc")
    @classmethod
    def timezone_required(cls, value: datetime | None) -> datetime | None:
        return _aware(value, required=value is not None)

    @field_validator("feedback_event_type")
    @classmethod
    def known_event(cls, value: str) -> str:
        normalized = value.strip().upper()
        if normalized not in FEEDBACK_EVENTS:
            raise ValueError("FEEDBACK_EVENT_TYPE_UNSUPPORTED")
        return normalized


class RecommendationLearningExample(BaseModel):
    """Point-in-time ranking example; target fields are clearly separated."""

    model_config = ConfigDict(extra="forbid")

    property_id_pseudo: str
    recommendation_id_pseudo: str
    semantic_fingerprint: str
    recommendation_type: str
    source_model_family: str
    source_model_version: str
    source_feature_version: str | None = None
    source_policy_version: str | None = None
    device_id_pseudo: str | None = None
    room_id_pseudo: str | None = None
    capability: str | None = None
    normalized_action: str | None = None
    normalized_value: str | None = None
    suggested_local_time: str | None = None
    generated_at_utc: datetime
    prior_presented_count: int = Field(ge=0)
    prior_accepted_count: int = Field(ge=0)
    prior_dismissed_count: int = Field(ge=0)
    cooldown_active: bool
    data_environment: str
    validation_mode: str
    # Target columns are not inputs. They are included in the learning
    # artifact so chronological evaluation can be reproduced exactly.
    feedback_label: Literal["POSITIVE", "NEGATIVE", "UNLABELED"]
    feedback_observed_at_utc: datetime | None = None

    @field_validator("generated_at_utc", "feedback_observed_at_utc")
    @classmethod
    def target_timestamps_are_aware(cls, value: datetime | None) -> datetime | None:
        return _aware(value, required=value is not None)


@dataclass(frozen=True)
class FeedbackExtractionResult:
    events: list[FeedbackSnapshotEvent]
    report: dict[str, Any]


FEEDBACK_SQL = """
SELECT f.id,
       f.recommendation_id,
       f.property_id,
       f.event_type,
       f.occurred_at,
       f.recommendation_type,
       f.semantic_fingerprint,
       f.source_model_family,
       f.source_model_version,
       f.source_feature_version,
       f.source_decision_policy_version,
       f.data_environment,
       f.validation_mode,
       r.generated_at,
       r.presented_at,
       r.device_id,
       r.room_id,
       r.capability,
       r.normalized_action,
       r.normalized_value,
       r.suggested_local_time
FROM recommendation_feedback_events f
JOIN recommendations r ON r.id = f.recommendation_id
WHERE (%s::timestamptz IS NULL OR f.occurred_at >= %s::timestamptz)
  AND (%s::timestamptz IS NULL OR f.occurred_at < %s::timestamptz)
  AND ((%s = 'PRODUCTION' AND f.data_environment = 'PRODUCTION')
       OR (%s = 'CONTROLLED_VALIDATION' AND f.data_environment IN ('PRODUCTION', 'DEVELOPMENT')))
ORDER BY f.occurred_at ASC, f.id ASC
"""


def _source_filter(mode: str) -> str:
    normalized = mode.strip().upper()
    if normalized not in {"PRODUCTION", "CONTROLLED_VALIDATION"}:
        raise ValueError("FEEDBACK_VALIDATION_MODE_UNSUPPORTED")
    return normalized


def extract_feedback_events(config: PipelineConfig, *, validation_mode: str = "PRODUCTION") -> FeedbackExtractionResult:
    """Read feedback facts using a read-only PostgreSQL session only."""
    mode = _source_filter(validation_mode)
    key = config.pseudonym_key.get_secret_value() if config.pseudonym_key else None
    start, end = config.observation_start, config.observation_end
    events: list[FeedbackSnapshotEvent] = []
    with _connect(config) as connection:
        with connection.cursor() as cursor:
            inventory = _schema_inventory(cursor)
            required = {"recommendation_feedback_events", "recommendations"}
            missing = sorted(required - set(inventory))
            if missing:
                raise RuntimeError("FEEDBACK_SCHEMA_NOT_AVAILABLE:" + ",".join(missing))
            cursor.execute(
                FEEDBACK_SQL,
                (start, start, end, end, mode, mode),
            )
            for row in cursor.fetchall():
                (
                    event_id, recommendation_id, property_id, event_type, occurred_at,
                    recommendation_type, semantic_fingerprint, model_family, model_version,
                    feature_version, policy_version, data_environment, row_mode,
                    generated_at, recommendation_presented_at, device_id, room_id,
                    capability, normalized_action, normalized_value, suggested_local_time,
                ) = row
                normalized_type = str(event_type).upper()
                event_presented_at = recommendation_presented_at
                if normalized_type == "PRESENTED" and event_presented_at is None:
                    event_presented_at = occurred_at
                events.append(FeedbackSnapshotEvent(
                    feedback_event_id=pseudonym("feedback", event_id, key),
                    property_id_pseudo=pseudonym("property", property_id, key),
                    recommendation_id_pseudo=pseudonym("recommendation", recommendation_id, key),
                    semantic_fingerprint=pseudonym("semantic", semantic_fingerprint, key),
                    recommendation_type=str(recommendation_type),
                    source_model_family=str(model_family or "UNKNOWN"),
                    source_model_version=str(model_version or "UNKNOWN"),
                    source_feature_version=feature_version,
                    source_policy_version=policy_version,
                    generated_at_utc=_aware(generated_at),
                    presented_at_utc=_aware(event_presented_at, required=False),
                    feedback_at_utc=_aware(occurred_at),
                    feedback_event_type=normalized_type,
                    explicit_label=label_for_event(normalized_type),
                    data_environment=str(data_environment or "UNKNOWN").upper(),
                    validation_mode=str(row_mode or mode),
                    device_id_pseudo=pseudonym("device", device_id, key) if device_id is not None else None,
                    room_id_pseudo=pseudonym("room", room_id, key) if room_id is not None else None,
                    capability=str(capability).upper() if capability else None,
                    normalized_action=str(normalized_action).upper() if normalized_action else None,
                    normalized_value=str(normalized_value) if normalized_value is not None else None,
                    suggested_local_time=str(suggested_local_time) if suggested_local_time is not None else None,
                ))

            cursor.execute(
                """
                SELECT COUNT(*), COUNT(DISTINCT property_id), MIN(generated_at), MAX(generated_at)
                FROM recommendations
                WHERE (%s::timestamptz IS NULL OR generated_at >= %s::timestamptz)
                  AND (%s::timestamptz IS NULL OR generated_at < %s::timestamptz)
                  AND ((%s = 'PRODUCTION' AND EXISTS (
                      SELECT 1 FROM recommendation_feedback_events f
                      WHERE f.recommendation_id = recommendations.id
                        AND f.data_environment = 'PRODUCTION'
                  )) OR (%s = 'CONTROLLED_VALIDATION' AND EXISTS (
                      SELECT 1 FROM recommendation_feedback_events f
                      WHERE f.recommendation_id = recommendations.id
                        AND f.data_environment IN ('PRODUCTION', 'DEVELOPMENT')
                  )))
                """,
                (start, start, end, end, mode, mode),
            )
            generated_count, generated_properties, generated_min, generated_max = cursor.fetchone()
            cursor.execute("SELECT current_database(), current_schema()")
            database_name, schema_name = cursor.fetchone()
            cursor.execute("SELECT version FROM flyway_schema_history WHERE success = true ORDER BY installed_rank DESC LIMIT 1")
            flyway_row = cursor.fetchone()
            flyway_version = str(flyway_row[0]) if flyway_row else "NOT_OBSERVED"
            cursor.execute("SHOW default_transaction_read_only")
            default_read_only = str(cursor.fetchone()[0]).lower() == "on"
            cursor.execute("SHOW transaction_read_only")
            transaction_read_only = str(cursor.fetchone()[0]).lower() == "on"

    events.sort(key=lambda item: (item.feedback_at_utc, item.feedback_event_id))
    distinct_recommendations = {item.recommendation_id_pseudo for item in events}
    counts = Counter(item.feedback_event_type for item in events)
    for event_type, count in counts.items():
        FEEDBACK_EVENT_METRIC.labels(event_type).inc(count)
    for label, count in (("POSITIVE", counts.get("ACCEPTED", 0)), ("NEGATIVE", counts.get("DISMISSED", 0)), ("UNLABELED", sum(counts.get(item, 0) for item in UNLABELED_EVENTS))):
        if count:
            FEEDBACK_LABEL_METRIC.labels(label).inc(count)
    report = {
        "schema_version": FEEDBACK_SCHEMA_VERSION,
        "label_policy": LABEL_POLICY_VERSION,
        "validation_mode": mode,
        "read_only_connection": default_read_only and transaction_read_only,
        "database": {"name": str(database_name), "schema": str(schema_name)},
        "flyway_version": flyway_version,
        "source_extraction_window": {"start": start, "end": end},
        "generated_count": int(generated_count or 0),
        "generated_property_count": int(generated_properties or 0),
        "generated_earliest": generated_min.isoformat() if generated_min else None,
        "generated_latest": generated_max.isoformat() if generated_max else None,
        # Surface is intentionally limited to explicit presentation acknowledgement.
        "surface_count": len({item.recommendation_id_pseudo for item in events if item.feedback_event_type == "PRESENTED"}),
        "presented_count": len({item.recommendation_id_pseudo for item in events if item.feedback_event_type == "PRESENTED"}),
        "accepted_count": counts.get("ACCEPTED", 0),
        "dismissed_count": counts.get("DISMISSED", 0),
        "expired_count": counts.get("EXPIRED", 0),
        "unlabeled_count": sum(counts.get(event_type, 0) for event_type in UNLABELED_EVENTS),
        "positive_labels": counts.get("ACCEPTED", 0),
        "negative_labels": counts.get("DISMISSED", 0),
        "feedback_event_count": len(events),
        "recommendation_count_with_feedback": len(distinct_recommendations),
        "property_count": len({item.property_id_pseudo for item in events}),
        "earliest_feedback": events[0].feedback_at_utc.isoformat() if events else None,
        "latest_feedback": events[-1].feedback_at_utc.isoformat() if events else None,
        "source_watermark_utc": events[-1].feedback_at_utc.isoformat() if events else None,
        "operational_database_modified": False,
        "mqtt_or_device_execution": False,
    }
    return FeedbackExtractionResult(events, report)


def _canonical_json(rows: Iterable[BaseModel]) -> bytes:
    payload = [row.model_dump(mode="json") for row in rows]
    payload.sort(key=lambda item: (item.get("feedback_at_utc") or item.get("generated_at_utc") or "", item.get("feedback_event_id") or item.get("recommendation_id_pseudo") or ""))
    return json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")


def _utc_array(values: list[datetime | None], pa):
    return pa.array(values, type=pa.timestamp("us", tz="UTC"))


def feedback_arrow_schema():
    import pyarrow as pa

    return pa.schema([
        pa.field("feedback_event_id", pa.large_string()),
        pa.field("property_id_pseudo", pa.large_string()),
        pa.field("recommendation_id_pseudo", pa.large_string()),
        pa.field("semantic_fingerprint", pa.large_string()),
        pa.field("recommendation_type", pa.large_string()),
        pa.field("source_model_family", pa.large_string()),
        pa.field("source_model_version", pa.large_string()),
        pa.field("source_feature_version", pa.large_string()),
        pa.field("source_policy_version", pa.large_string()),
        pa.field("generated_at_utc", pa.timestamp("us", tz="UTC")),
        pa.field("presented_at_utc", pa.timestamp("us", tz="UTC")),
        pa.field("feedback_at_utc", pa.timestamp("us", tz="UTC")),
        pa.field("feedback_event_type", pa.large_string()),
        pa.field("explicit_label", pa.large_string()),
        pa.field("data_environment", pa.large_string()),
        pa.field("validation_mode", pa.large_string()),
        pa.field("device_id_pseudo", pa.large_string()),
        pa.field("room_id_pseudo", pa.large_string()),
        pa.field("capability", pa.large_string()),
        pa.field("normalized_action", pa.large_string()),
        pa.field("normalized_value", pa.large_string()),
        pa.field("suggested_local_time", pa.large_string()),
    ])


def write_feedback_snapshot(events: list[FeedbackSnapshotEvent], output: Path, metadata_path: Path,
                            report: dict[str, Any], *, dataset_version: str = "recommendation_feedback_validation_v1") -> dict[str, Any]:
    """Write one immutable Parquet artifact and its safe metadata sidecar."""
    if output.exists() or metadata_path.exists():
        FEEDBACK_SNAPSHOT_FAILURE_METRIC.inc()
        raise FileExistsError("FEEDBACK_SNAPSHOT_ALREADY_EXISTS")
    try:
        import pyarrow as pa
        import pyarrow.parquet as pq
    except ImportError as error:  # pragma: no cover
        FEEDBACK_SNAPSHOT_FAILURE_METRIC.inc()
        raise RuntimeError("pyarrow is required for feedback snapshots") from error
    ordered = sorted(events, key=lambda item: (item.feedback_at_utc, item.feedback_event_id))
    rows = [item.model_dump(mode="python") for item in ordered]
    table = pa.Table.from_pylist(rows, schema=feedback_arrow_schema())
    created_at = datetime.now(timezone.utc).replace(microsecond=0)
    content_hash = hashlib.sha256(_canonical_json(ordered)).hexdigest()
    metadata = {
        "dataset_version": dataset_version,
        "schema_version": FEEDBACK_SCHEMA_VERSION,
        "label_policy": LABEL_POLICY_VERSION,
        "feature_contract": FEATURE_CONTRACT_VERSION,
        "future_model_family": UTILITY_RANKER_MODEL_FAMILY,
        "readiness_policy": READINESS_POLICY_VERSION,
        "created_at_utc": created_at.isoformat().replace("+00:00", "Z"),
        "row_count": len(ordered),
        "property_count": len({item.property_id_pseudo for item in ordered}),
        "earliest_feedback": ordered[0].feedback_at_utc.isoformat() if ordered else None,
        "latest_feedback": ordered[-1].feedback_at_utc.isoformat() if ordered else None,
        "source_watermark_utc": ordered[-1].feedback_at_utc.isoformat() if ordered else None,
        "content_sha256": content_hash,
        "report": report,
        "immutable": True,
    }
    table = table.replace_schema_metadata({
        **(table.schema.metadata or {}),
        **{key.encode(): json.dumps(value, sort_keys=True, default=str).encode() for key, value in metadata.items()},
    })
    output.parent.mkdir(parents=True, exist_ok=True)
    metadata_path.parent.mkdir(parents=True, exist_ok=True)
    temp_output = output.with_name(output.name + ".tmp")
    temp_metadata = metadata_path.with_name(metadata_path.name + ".tmp")
    try:
        pq.write_table(table, temp_output, compression="zstd", use_dictionary=True)
        temp_metadata.write_text(json.dumps(metadata, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        os.replace(temp_output, output)
        os.replace(temp_metadata, metadata_path)
    except Exception:
        FEEDBACK_SNAPSHOT_FAILURE_METRIC.inc()
        raise
    FEEDBACK_SNAPSHOT_METRIC.labels("SUCCESS").inc()
    return {**metadata, "snapshot_path": str(output), "metadata_path": str(metadata_path)}


def feedback_feature_arrow_schema():
    import pyarrow as pa

    return pa.schema([
        pa.field("property_id_pseudo", pa.large_string()),
        pa.field("recommendation_id_pseudo", pa.large_string()),
        pa.field("semantic_fingerprint", pa.large_string()),
        pa.field("recommendation_type", pa.large_string()),
        pa.field("source_model_family", pa.large_string()),
        pa.field("source_model_version", pa.large_string()),
        pa.field("source_feature_version", pa.large_string()),
        pa.field("source_policy_version", pa.large_string()),
        pa.field("device_id_pseudo", pa.large_string()),
        pa.field("room_id_pseudo", pa.large_string()),
        pa.field("capability", pa.large_string()),
        pa.field("normalized_action", pa.large_string()),
        pa.field("normalized_value", pa.large_string()),
        pa.field("suggested_local_time", pa.large_string()),
        pa.field("generated_at_utc", pa.timestamp("us", tz="UTC")),
        pa.field("prior_presented_count", pa.int64()),
        pa.field("prior_accepted_count", pa.int64()),
        pa.field("prior_dismissed_count", pa.int64()),
        pa.field("cooldown_active", pa.bool_()),
        pa.field("data_environment", pa.large_string()),
        pa.field("validation_mode", pa.large_string()),
        pa.field("feedback_label", pa.large_string()),
        pa.field("feedback_observed_at_utc", pa.timestamp("us", tz="UTC")),
    ])


def build_learning_features(events: list[FeedbackSnapshotEvent]) -> list[RecommendationLearningExample]:
    """Build one property-local, point-in-time example per recommendation."""
    by_recommendation: dict[str, list[FeedbackSnapshotEvent]] = defaultdict(list)
    for event in events:
        by_recommendation[event.recommendation_id_pseudo].append(event)
    ordered_events = sorted(events, key=lambda item: (item.feedback_at_utc, item.feedback_event_id))
    examples: list[RecommendationLearningExample] = []
    for recommendation_id, history in sorted(by_recommendation.items()):
        first = min(history, key=lambda item: (item.generated_at_utc, item.feedback_event_id))
        prior = [event for event in ordered_events
                 if event.property_id_pseudo == first.property_id_pseudo
                 and event.feedback_at_utc < first.generated_at_utc]
        same_semantic_prior = [event for event in prior if event.semantic_fingerprint == first.semantic_fingerprint]
        terminal = next((event for event in sorted(history, key=lambda item: item.feedback_at_utc)
                         if event.feedback_event_type in {POSITIVE_EVENT, NEGATIVE_EVENT}), None)
        examples.append(RecommendationLearningExample(
            property_id_pseudo=first.property_id_pseudo,
            recommendation_id_pseudo=recommendation_id,
            semantic_fingerprint=first.semantic_fingerprint,
            recommendation_type=first.recommendation_type,
            source_model_family=first.source_model_family,
            source_model_version=first.source_model_version,
            source_feature_version=first.source_feature_version,
            source_policy_version=first.source_policy_version,
            device_id_pseudo=first.device_id_pseudo,
            room_id_pseudo=first.room_id_pseudo,
            capability=first.capability,
            normalized_action=first.normalized_action,
            normalized_value=first.normalized_value,
            suggested_local_time=first.suggested_local_time,
            generated_at_utc=first.generated_at_utc,
            prior_presented_count=sum(event.feedback_event_type == "PRESENTED" for event in prior),
            prior_accepted_count=sum(event.feedback_event_type == POSITIVE_EVENT for event in prior),
            prior_dismissed_count=sum(event.feedback_event_type == NEGATIVE_EVENT for event in prior),
            cooldown_active=any(event.feedback_event_type == NEGATIVE_EVENT
                                and first.generated_at_utc - timedelta(days=30) <= event.feedback_at_utc < first.generated_at_utc
                                for event in same_semantic_prior),
            data_environment=first.data_environment,
            validation_mode=first.validation_mode,
            feedback_label=terminal.explicit_label if terminal else "UNLABELED",
            feedback_observed_at_utc=terminal.feedback_at_utc if terminal else None,
        ))
    return examples


def write_learning_features(examples: list[RecommendationLearningExample], output: Path, metadata_path: Path) -> dict[str, Any]:
    if output.exists() or metadata_path.exists():
        raise FileExistsError("FEEDBACK_FEATURE_SNAPSHOT_ALREADY_EXISTS")
    try:
        import pyarrow as pa
        import pyarrow.parquet as pq
    except ImportError as error:  # pragma: no cover
        raise RuntimeError("pyarrow is required for feedback feature snapshots") from error
    ordered = sorted(examples, key=lambda item: (item.generated_at_utc, item.recommendation_id_pseudo))
    table = pa.Table.from_pylist([item.model_dump(mode="python") for item in ordered], schema=feedback_feature_arrow_schema())
    content_hash = hashlib.sha256(_canonical_json(ordered)).hexdigest()
    metadata = {
        "dataset_version": FEATURE_CONTRACT_VERSION,
        "schema_version": FEATURE_CONTRACT_VERSION,
        "label_policy": LABEL_POLICY_VERSION,
        "future_model_family": UTILITY_RANKER_MODEL_FAMILY,
        "row_count": len(ordered),
        "property_count": len({item.property_id_pseudo for item in ordered}),
        "target_columns": ["feedback_label", "feedback_observed_at_utc"],
        "feature_columns_exclude_targets": True,
        "content_sha256": content_hash,
        "immutable": True,
    }
    table = table.replace_schema_metadata({
        **(table.schema.metadata or {}),
        **{key.encode(): json.dumps(value, sort_keys=True, default=str).encode() for key, value in metadata.items()},
    })
    output.parent.mkdir(parents=True, exist_ok=True)
    metadata_path.parent.mkdir(parents=True, exist_ok=True)
    temp_output = output.with_name(output.name + ".tmp")
    temp_metadata = metadata_path.with_name(metadata_path.name + ".tmp")
    pq.write_table(table, temp_output, compression="zstd", use_dictionary=True)
    temp_metadata.write_text(json.dumps(metadata, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    os.replace(temp_output, output)
    os.replace(temp_metadata, metadata_path)
    return {**metadata, "snapshot_path": str(output), "metadata_path": str(metadata_path)}


def assess_feedback_readiness(events: list[FeedbackSnapshotEvent], report: dict[str, Any] | None = None) -> dict[str, Any]:
    """Apply a versioned, property-local readiness gate without training."""
    grouped: dict[str, list[FeedbackSnapshotEvent]] = defaultdict(list)
    for event in events:
        grouped[event.property_id_pseudo].append(event)
    per_property: dict[str, dict[str, Any]] = {}
    for property_id, rows in sorted(grouped.items()):
        positive = sum(row.explicit_label == "POSITIVE" for row in rows)
        negative = sum(row.explicit_label == "NEGATIVE" for row in rows)
        presented = len({row.recommendation_id_pseudo for row in rows if row.feedback_event_type == "PRESENTED"})
        periods = len({row.feedback_at_utc.strftime("%Y-%m") for row in rows})
        days = len({row.feedback_at_utc.date().isoformat() for row in rows})
        reasons: list[str] = []
        for key, value in (
            ("minimum_presented_examples", presented),
            ("minimum_positive_labels", positive),
            ("minimum_negative_labels", negative),
            ("minimum_observation_periods", periods),
            ("minimum_distinct_days", days),
        ):
            if value < READINESS_DEFAULTS[key]:
                reasons.append(f"{key.upper()}_NOT_MET")
        per_property[property_id] = {
            "status": "READY" if not reasons else "NOT_READY",
            "presented": presented,
            "positive": positive,
            "negative": negative,
            "unlabeled": sum(row.explicit_label == "UNLABELED" for row in rows),
            "observation_periods": periods,
            "distinct_days": days,
            "reasons": reasons,
        }
    ready = bool(per_property) and all(item["status"] == "READY" for item in per_property.values())
    diagnostics = report or {}
    return {
        "policy_version": READINESS_POLICY_VERSION,
        "status": "READY" if ready else "NOT_READY",
        "model_created": False,
        "model_activated": False,
        "thresholds": READINESS_DEFAULTS,
        "per_property": per_property,
        "property_count": len(per_property),
        "generated_count": diagnostics.get("generated_count", len({row.recommendation_id_pseudo for row in events})),
        "surface_count": diagnostics.get("surface_count", 0),
        "presented_count": diagnostics.get("presented_count", 0),
        "accepted_count": diagnostics.get("accepted_count", 0),
        "dismissed_count": diagnostics.get("dismissed_count", 0),
        "expired_count": diagnostics.get("expired_count", 0),
        "unlabeled_count": diagnostics.get("unlabeled_count", 0),
        "chronological_holdout_available": len({row.feedback_at_utc.date() for row in events}) >= 2,
        "metrics_available": False,
        "reason": "NO_REAL_FEEDBACK_LABELS" if not events else "READINESS_POLICY_NOT_MET",
    }


def record_feedback_mlflow_lineage(*, tracking_uri: str | None, readiness: dict[str, Any],
                                   metadata_path: Path, property_ids: list[str]) -> dict[str, Any]:
    """Record dataset lineage only; never starts a training or promotion run."""
    if not tracking_uri or not property_ids:
        return {
            "status": "NOT_RUN",
            "reason": "NO_TRACKING_URI" if not tracking_uri else "NO_FEEDBACK_ROWS",
            "run_type": "FEEDBACK_DATASET_LINEAGE",
            "training_started": False,
        }
    try:
        import mlflow
        mlflow.set_tracking_uri(tracking_uri)
        mlflow.set_experiment("casahost-feedback-lineage")
        with mlflow.start_run(run_name="feedback_dataset_lineage") as run:
            mlflow.log_params({
                "schema_version": FEEDBACK_SCHEMA_VERSION,
                "label_policy": LABEL_POLICY_VERSION,
                "feature_contract": FEATURE_CONTRACT_VERSION,
                "readiness_policy": READINESS_POLICY_VERSION,
                "property_scope": ",".join(sorted(property_ids))[:500],
                "training_started": "false",
            })
            mlflow.log_metrics({
                "property_count": float(readiness.get("property_count", 0)),
                "presented_count": float(readiness.get("presented_count", 0)),
                "positive_count": float(readiness.get("accepted_count", 0)),
                "negative_count": float(readiness.get("dismissed_count", 0)),
            })
            mlflow.log_artifact(str(metadata_path), artifact_path="feedback_dataset")
            return {"status": "PASS", "run_id": run.info.run_id, "run_type": "FEEDBACK_DATASET_LINEAGE", "training_started": False}
    except ImportError:
        return {"status": "NOT_RUN", "reason": "MLFLOW_NOT_INSTALLED", "run_type": "FEEDBACK_DATASET_LINEAGE", "training_started": False}
