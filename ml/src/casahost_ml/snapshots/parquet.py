from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

from casahost_ml.schemas import ScheduleOpportunityEvent


CANONICAL_SCHEMA_VERSION = "schedule_opportunity_events_schema_v1"
CANONICAL_LOCAL_TIMEZONE = "Africa/Casablanca"
CANONICAL_EVENT_COLUMNS = (
    "dataset_event_id", "property_id_pseudo", "room_id_pseudo", "device_id_pseudo",
    "device_type", "capability", "normalized_action", "normalized_value",
    "requested_at_utc", "property_timezone", "local_datetime", "local_date",
    "local_time", "local_hour", "day_of_week", "is_weekend", "outcome", "origin",
    "data_environment", "physical_source",
)


def canonical_arrow_schema():
    """Return the immutable Arrow contract used by all event snapshots.

    This intentionally mirrors the frozen V1 Parquet schema.  In particular,
    strings remain ``large_string`` and local behavior remains represented as
    a timezone-aware Casablanca timestamp, rather than relying on inference
    from the number or nullability of incremental rows.
    """
    import pyarrow as pa

    return pa.schema([
        pa.field("dataset_event_id", pa.large_string()),
        pa.field("property_id_pseudo", pa.large_string()),
        pa.field("room_id_pseudo", pa.large_string()),
        pa.field("device_id_pseudo", pa.large_string()),
        pa.field("device_type", pa.large_string()),
        pa.field("capability", pa.large_string()),
        pa.field("normalized_action", pa.large_string()),
        pa.field("normalized_value", pa.large_string()),
        pa.field("requested_at_utc", pa.timestamp("us", tz="UTC")),
        pa.field("property_timezone", pa.large_string()),
        pa.field("local_datetime", pa.timestamp("us", tz=CANONICAL_LOCAL_TIMEZONE)),
        pa.field("local_date", pa.date32()),
        pa.field("local_time", pa.large_string()),
        pa.field("local_hour", pa.int64()),
        pa.field("day_of_week", pa.int64()),
        pa.field("is_weekend", pa.bool_()),
        pa.field("outcome", pa.large_string()),
        pa.field("origin", pa.large_string()),
        pa.field("data_environment", pa.large_string()),
        pa.field("physical_source", pa.large_string()),
    ])


class SnapshotSchemaError(ValueError):
    """Safe, structured error for an incompatible snapshot representation."""

    def __init__(self, code: str, *, stage: str, column: str | None = None,
                 source_type: str | None = None, incremental_type: str | None = None,
                 target_type: str | None = None, detail: str | None = None,
                 original: BaseException | None = None):
        self.code = code
        self.pipeline_stage = stage
        self.column = column
        self.source_type = source_type
        self.incremental_type = incremental_type
        self.target_type = target_type
        self.detail = detail
        self.original = original
        super().__init__(code)

    def diagnostics(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "runtime_error_category": self.code,
            "pipeline_stage": self.pipeline_stage,
        }
        if self.original is not None:
            payload["exception_type"] = type(self.original).__name__
            payload["exception_message"] = _safe_exception_message(self.original)
        if self.column is not None:
            payload["column"] = self.column
        if self.source_type is not None:
            payload["v1_type"] = self.source_type
        if self.incremental_type is not None:
            payload["incremental_type"] = self.incremental_type
        if self.target_type is not None:
            payload["canonical_type"] = self.target_type
        if self.detail is not None:
            payload["detail"] = self.detail
        return payload


def _safe_exception_message(error: BaseException) -> str:
    """Keep Arrow's type/column context while avoiding credential leakage."""
    message = str(error).replace("\r", " ").replace("\n", " ")
    message = re.sub(r"(?i)(password|passwd|secret|token|dsn|postgres(?:ql)?://)[^\s,;]+", "[REDACTED]", message)
    return message[:800]


def _row_dict(event: ScheduleOpportunityEvent) -> dict[str, Any]:
    # Keep native datetime/date values so Parquet carries typed columns.  The
    # canonical checksum serializes them explicitly below.
    return event.model_dump(mode="python")


def _canonical_rows(events: Iterable[ScheduleOpportunityEvent]) -> bytes:
    ordered = sorted(events, key=lambda event: (
        event.local_datetime, event.property_id_pseudo, event.device_id_pseudo,
        event.capability, event.normalized_action, event.dataset_event_id,
    ))
    rows = [_row_dict(event) for event in ordered]
    return json.dumps(rows, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")


def _polars_frame(events: list[ScheduleOpportunityEvent]):
    try:
        import polars as pl
    except ImportError as error:  # pragma: no cover - dependency installation issue
        raise RuntimeError("polars is required to write dataset snapshots") from error
    rows = [_row_dict(event) for event in events]
    schema_overrides = {
        name: pl.String for name in (
            "dataset_event_id", "property_id_pseudo", "room_id_pseudo", "device_id_pseudo",
            "device_type", "capability", "normalized_action", "normalized_value",
            "property_timezone", "local_time", "outcome", "origin",
            "data_environment", "physical_source",
        )
    }
    schema_overrides.update({
        "requested_at_utc": pl.Datetime("us", "UTC"),
        "local_datetime": pl.Datetime("us", CANONICAL_LOCAL_TIMEZONE),
        "local_date": pl.Date,
        "local_hour": pl.Int64,
        "day_of_week": pl.Int64,
        "is_weekend": pl.Boolean,
    })
    if rows:
        frame = pl.DataFrame(rows, schema_overrides=schema_overrides, strict=False)
        return frame.select(CANONICAL_EVENT_COLUMNS).sort([
            "local_datetime", "property_id_pseudo", "device_id_pseudo",
            "capability", "normalized_action", "dataset_event_id",
        ])
    return pl.DataFrame({
        "dataset_event_id": pl.Series([], dtype=pl.String),
        "property_id_pseudo": pl.Series([], dtype=pl.String),
        "room_id_pseudo": pl.Series([], dtype=pl.String),
        "device_id_pseudo": pl.Series([], dtype=pl.String),
        "device_type": pl.Series([], dtype=pl.String),
        "capability": pl.Series([], dtype=pl.String),
        "normalized_action": pl.Series([], dtype=pl.String),
        "normalized_value": pl.Series([], dtype=pl.String),
        "requested_at_utc": pl.Series([], dtype=pl.Datetime("us", "UTC")),
        "property_timezone": pl.Series([], dtype=pl.String),
        "local_datetime": pl.Series([], dtype=pl.Datetime("us", CANONICAL_LOCAL_TIMEZONE)),
        "local_date": pl.Series([], dtype=pl.Date),
        "local_time": pl.Series([], dtype=pl.String),
        "local_hour": pl.Series([], dtype=pl.Int64),
        "day_of_week": pl.Series([], dtype=pl.Int64),
        "is_weekend": pl.Series([], dtype=pl.Boolean),
        "outcome": pl.Series([], dtype=pl.String),
        "origin": pl.Series([], dtype=pl.String),
        "data_environment": pl.Series([], dtype=pl.String),
        "physical_source": pl.Series([], dtype=pl.String),
    })


def arrow_schema_summary(table) -> dict[str, Any]:
    """Return structural Arrow metadata only (no row values)."""
    schema = getattr(table, "schema", table)
    names = getattr(table, "column_names", list(schema.names))
    return {
        "column_count": len(names),
        "columns": [
            {"name": field.name, "type": str(field.type), "nullable": field.nullable}
            for field in schema
        ],
    }


def build_event_arrow_table(events: list[ScheduleOpportunityEvent]):
    """Build the inferred Arrow table without performing the canonical cast."""
    return _polars_frame(events).to_arrow()


def cast_arrow_table_to_canonical(table, *, stage: str = "SNAPSHOT_SCHEMA_CAST"):
    """Cast one structural Arrow table to the immutable event schema."""
    try:
        schema = canonical_arrow_schema()
        if set(table.column_names) != set(CANONICAL_EVENT_COLUMNS):
            missing = sorted(set(CANONICAL_EVENT_COLUMNS) - set(table.column_names))
            extra = sorted(set(table.column_names) - set(CANONICAL_EVENT_COLUMNS))
            raise SnapshotSchemaError(
                "SNAPSHOT_SCHEMA_COLUMNS_INVALID", stage=stage,
                detail=f"missing={missing};extra={extra}",
            )
        table = table.select(list(CANONICAL_EVENT_COLUMNS))
        for actual_field, target_field in zip(table.schema, schema):
            if actual_field.type != target_field.type or actual_field.nullable != target_field.nullable:
                raise SnapshotSchemaError(
                    "ArrowInvalid", stage=stage, column=target_field.name,
                    source_type=str(actual_field.type),
                    incremental_type=str(actual_field.type),
                    target_type=str(target_field.type),
                    detail=f"nullable={actual_field.nullable}->{target_field.nullable}",
                )
        return table.cast(schema, safe=False)
    except SnapshotSchemaError:
        raise
    except Exception as error:
        # ArrowInvalid messages may contain values; expose only the type-level
        # stage and canonical target contract to callers.
        raise SnapshotSchemaError(
            "ArrowInvalid", stage=stage,
            target_type=str(canonical_arrow_schema()),
            original=error,
        ) from error


def canonical_arrow_table(events: list[ScheduleOpportunityEvent], *, stage: str = "SNAPSHOT_SCHEMA_CAST"):
    """Build and cast a table to the frozen event schema before concatenation."""
    return cast_arrow_table_to_canonical(build_event_arrow_table(events), stage=stage)


def validate_snapshot_schema(path: Path) -> dict[str, Any]:
    """Validate a Parquet artifact against the immutable V1/V2 contract."""
    try:
        import pyarrow.parquet as pq
        table = pq.read_table(path, columns=list(CANONICAL_EVENT_COLUMNS))
    except Exception as error:
        raise SnapshotSchemaError("ArrowInvalid", stage="V1_SCHEMA_READ", original=error) from error
    expected = canonical_arrow_schema()
    actual = table.schema
    if list(actual.names) != list(expected.names):
        raise SnapshotSchemaError(
            "SNAPSHOT_SCHEMA_COLUMNS_INVALID", stage="V1_SCHEMA_VALIDATE",
            detail=f"expected_order={list(expected.names)};actual_order={list(actual.names)}",
        )
    for expected_field, actual_field in zip(expected, actual):
        if actual_field.type != expected_field.type or actual_field.nullable != expected_field.nullable:
            raise SnapshotSchemaError(
                "SNAPSHOT_SCHEMA_TYPE_INVALID", stage="V1_SCHEMA_VALIDATE",
                column=expected_field.name,
                source_type=str(actual_field.type),
                target_type=str(expected_field.type),
                detail=f"nullable={actual_field.nullable}->{expected_field.nullable}",
            )
    return {"schema_version": CANONICAL_SCHEMA_VERSION, "columns": list(actual.names)}


def snapshot_arrow_schema(path: Path) -> dict[str, Any]:
    """Read structural Parquet schema metadata without reading row values."""
    try:
        import pyarrow.parquet as pq
        return arrow_schema_summary(pq.read_schema(path))
    except Exception as error:
        raise SnapshotSchemaError("ArrowInvalid", stage="V1_SCHEMA_READ", original=error) from error


def write_snapshot(events: list[ScheduleOpportunityEvent], report: dict[str, Any],
                   output_dir: Path, dataset_version: str, schema_version: str,
                   extraction_window: dict[str, Any] | None = None) -> tuple[Path, dict[str, Any]]:
    """Write a deterministic-schema Parquet file plus a sidecar report.

    The file checksum is intentionally calculated over canonical row content,
    avoiding the circularity of embedding a hash of a file inside itself.
    """
    try:
        import pyarrow.parquet as pq
    except ImportError as error:  # pragma: no cover - dependency installation issue
        raise RuntimeError("pyarrow is required to write Parquet snapshots") from error
    table = canonical_arrow_table(events, stage="SNAPSHOT_SCHEMA_CAST")
    now = datetime.now(timezone.utc).replace(microsecond=0)
    canonical = _canonical_rows(events)
    content_hash = hashlib.sha256(canonical).hexdigest()
    validation_mode = report.get("validation_mode", "PRODUCTION")
    default_environment_filter = ["PRODUCTION"] if validation_mode == "PRODUCTION" else ["DEVELOPMENT"]
    default_physical_source_filter = (
        ["REAL_CONTROLLER", "SIMULATOR"]
        if validation_mode == "OWNER_BEHAVIOR_VALIDATION" else ["REAL_CONTROLLER"]
    )
    metadata = {
        "dataset_version": dataset_version,
        "schema_version": schema_version,
        "source_schema_version": report.get("source_schema_version", "NOT_OBSERVED"),
        "validation_mode": validation_mode,
        "source_label": report.get("source_label", "UNSPECIFIED"),
        "created_at_utc": now.isoformat().replace("+00:00", "Z"),
        "source_extraction_window": extraction_window or {},
        "filters": {
            "origin": "DIRECT_MANUAL_OWNER",
            "outcome": "SUCCESS",
            "data_environment": report.get("environment_filter", default_environment_filter),
            "physical_source": report.get("physical_source_filter", default_physical_source_filter),
        },
        "row_count": len(events),
        "property_count": len({event.property_id_pseudo for event in events}),
        "event_count": len(events),
        "earliest_event": min((event.requested_at_utc.isoformat() for event in events), default=None),
        "latest_event": max((event.requested_at_utc.isoformat() for event in events), default=None),
        "unknown_excluded_counts": report.get("exclusion_counts", {}),
        "legacy_unclassified_dimensions": report.get("legacy_unclassified_dimensions", {}),
        "runtime_counts": report.get("runtime_counts", {}),
        "scene_origin_distribution": report.get("scene_origin_distribution", []),
        "schema_capabilities": report.get("schema_capabilities", {}),
        "database": report.get("database", {}),
        "flyway_version": report.get("flyway_version", "NOT_OBSERVED"),
        "dataset_policy": report.get("dataset_policy"),
        "owner_behavior_manifest": report.get("owner_behavior_manifest", {}),
        "content_sha256": content_hash,
    }
    encoded_meta = {key.encode(): json.dumps(value, sort_keys=True).encode()
                    for key, value in metadata.items()}
    existing_meta = dict(table.schema.metadata or {})
    existing_meta.update(encoded_meta)
    table = table.replace_schema_metadata(existing_meta)
    output_dir.mkdir(parents=True, exist_ok=True)
    stamp = now.strftime("%Y%m%dT%H%M%SZ")
    output_path = output_dir / f"{dataset_version}_{stamp}.parquet"
    pq.write_table(table, output_path, compression="zstd", use_dictionary=True)
    report_payload = {**report, "snapshot": metadata, "snapshot_path": str(output_path)}
    report_path = output_dir / f"{dataset_version}_{stamp}.report.json"
    report_path.write_text(json.dumps(report_payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return output_path, report_payload


def read_snapshot(path: Path) -> list[ScheduleOpportunityEvent]:
    try:
        import polars as pl
    except ImportError as error:  # pragma: no cover
        raise RuntimeError("polars is required to read dataset snapshots") from error
    validate_snapshot_schema(path)
    frame = pl.read_parquet(path)
    return [ScheduleOpportunityEvent(**row) for row in frame.to_dicts()]


def read_snapshot_metadata(path: Path) -> dict[str, Any]:
    """Read a snapshot metadata sidecar or embedded Parquet metadata.

    R3.4C writes ``*.metadata.json`` sidecars.  Treating that path as a
    Parquet file produces ArrowInvalid ("Parquet magic bytes not found")
    before V2 assembly begins, so JSON sidecars are the first-class path.
    """
    if path.suffix.lower() == ".json":
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
            raise SnapshotSchemaError(
                "ArrowInvalid", stage="READ_V1_METADATA", original=error,
            ) from error
        if not isinstance(payload, dict):
            raise SnapshotSchemaError(
                "SNAPSHOT_METADATA_INVALID", stage="READ_V1_METADATA",
                detail="metadata sidecar must contain a JSON object",
            )
        return payload
    try:
        import pyarrow.parquet as pq
    except ImportError as error:  # pragma: no cover
        raise RuntimeError("pyarrow is required to read snapshot metadata") from error
    try:
        raw = pq.read_schema(path).metadata or {}
    except Exception as error:
        raise SnapshotSchemaError("ArrowInvalid", stage="READ_V1_METADATA", original=error) from error
    result: dict[str, Any] = {}
    for key, value in raw.items():
        try:
            result[key.decode("utf-8")] = json.loads(value.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            continue
    return result
