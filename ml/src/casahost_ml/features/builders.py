from __future__ import annotations

"""Pure, property-scoped feature builders for M10-R4.

These functions accept an already approved immutable event snapshot.  They do
not open a database connection and do not have any operational side effects.
"""

import hashlib
import math
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Iterable, Sequence
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import pyarrow as pa
import pyarrow.parquet as pq

from casahost_ml.baseline.routine import (
    BaselineConfig,
    _key,
    _local_window,
    _minutes,
    circular_distance_minutes,
    detect_routines,
)
from casahost_ml.features.contracts import (
    FEATURE_SCHEMA_VERSION,
    NEXT_ACTION_FEATURE_VERSION,
    SCHEDULE_FEATURE_VERSION,
    FeatureManifest,
    next_action_arrow_schema,
    schedule_opportunity_arrow_schema,
    schema_checksum,
    source_checksum,
    stable_id,
    utc_now,
)
from casahost_ml.features.time import local_time_features
from casahost_ml.schemas import ScheduleOpportunityEvent


class FeatureBuildError(ValueError):
    """Safe error for a contract, scope, or point-in-time violation."""

    def __init__(self, code: str, detail: str | None = None):
        self.code = code
        self.detail = detail
        super().__init__(code)


def _ordered_events(events: Iterable[ScheduleOpportunityEvent], property_id_pseudo: str) -> list[ScheduleOpportunityEvent]:
    rows = list(events)
    if any(row.property_id_pseudo != property_id_pseudo for row in rows):
        raise FeatureBuildError("PROPERTY_ISOLATION_VIOLATION")
    if any(row.origin != "DIRECT_MANUAL_OWNER" or row.outcome != "SUCCESS" for row in rows):
        raise FeatureBuildError("INELIGIBLE_SOURCE_ROW", "feature builders require approved successful direct-manual rows")
    for row in rows:
        # Re-derive local values from the UTC instant.  This prevents a stale
        # or hand-edited local column from becoming a feature.
        derived = local_time_features(row.requested_at_utc, row.property_timezone)
        if derived["local_date"] != row.local_date or derived["local_time"] != row.local_time:
            raise FeatureBuildError("LOCAL_TIME_DERIVATION_MISMATCH")
        try:
            ZoneInfo(row.property_timezone)
        except (ZoneInfoNotFoundError, ValueError) as error:
            raise FeatureBuildError("UNKNOWN_TIMEZONE") from error
    return sorted(rows, key=lambda row: (row.requested_at_utc, row.dataset_event_id))


def _safe_ratio(numerator: int, denominator: int) -> float:
    return round(numerator / denominator, 6) if denominator else 0.0


def _time_context(instant: datetime, timezone_name: str) -> dict[str, object]:
    local = instant.astimezone(ZoneInfo(timezone_name))
    hour = local.hour + local.minute / 60.0 + local.second / 3600.0
    angle = 2.0 * math.pi * hour / 24.0
    dow_angle = 2.0 * math.pi * (local.isoweekday() - 1) / 7.0
    return {
        "observation_local_date": local.date(),
        "observation_local_time": local.strftime("%H:%M:%S"),
        "local_hour": local.hour,
        "hour_sin": math.sin(angle),
        "hour_cos": math.cos(angle),
        "day_of_week": local.isoweekday(),
        "dow_sin": math.sin(dow_angle),
        "dow_cos": math.cos(dow_angle),
        "is_weekend": local.isoweekday() >= 6,
    }


def build_next_action_features(
    events: Iterable[ScheduleOpportunityEvent],
    property_id_pseudo: str,
) -> list[dict]:
    """Build one row per observed transition, with the next event as label.

    For target ``i`` the cutoff is event ``i-1``.  The target event is never
    included in any feature window, which makes the point-in-time boundary
    explicit and testable.
    """
    ordered = _ordered_events(events, property_id_pseudo)
    if len(ordered) < 2:
        return []
    timezone_name = ordered[0].property_timezone
    if any(row.property_timezone != timezone_name for row in ordered):
        raise FeatureBuildError("INCONSISTENT_PROPERTY_TIMEZONE")
    output: list[dict] = []
    for index in range(1, len(ordered)):
        target = ordered[index]
        cutoff_event = ordered[index - 1]
        cutoff = cutoff_event.requested_at_utc.astimezone(timezone.utc)
        if target.requested_at_utc <= cutoff:
            # Equal timestamps do not establish a safe causal order.
            continue
        history = [row for row in ordered[:index] if row.requested_at_utc <= cutoff]
        if not history:
            continue
        previous = history[-1]
        same_key = _key(target)
        device_key = target.device_id_pseudo
        same = [row for row in history if _key(row) == same_key]
        device = [row for row in history if row.device_id_pseudo == device_key]

        def in_window(rows: Sequence[ScheduleOpportunityEvent], days: int) -> list[ScheduleOpportunityEvent]:
            lower = cutoff - timedelta(days=days)
            return [row for row in rows if lower <= row.requested_at_utc <= cutoff]

        same_1d, same_7d, same_30d = (in_window(same, days) for days in (1, 7, 30))
        device_1d, device_7d = (in_window(device, days) for days in (1, 7))
        current_local = cutoff.astimezone(ZoneInfo(timezone_name))
        same_recency = (cutoff - same[-1].requested_at_utc).total_seconds() / 60.0 if same else None
        device_recency = (cutoff - device[-1].requested_at_utc).total_seconds() / 60.0 if device else None
        previous_gap = (cutoff - previous.requested_at_utc).total_seconds() / 60.0
        context = _time_context(cutoff, timezone_name)
        output.append({
            "feature_row_id": stable_id(NEXT_ACTION_FEATURE_VERSION, property_id_pseudo, cutoff.isoformat(), target.dataset_event_id),
            "property_id_pseudo": property_id_pseudo,
            "room_id_pseudo": previous.room_id_pseudo,
            "observation_timezone": timezone_name,
            "observation_cutoff_utc": cutoff,
            **context,
            "previous_device_id_pseudo": previous.device_id_pseudo,
            "previous_device_type": previous.device_type,
            "previous_capability": previous.capability,
            "previous_normalized_action": previous.normalized_action,
            "previous_normalized_value": previous.normalized_value,
            "minutes_since_previous_action": round(previous_gap, 6),
            "minutes_since_same_action": round(same_recency, 6) if same_recency is not None else None,
            "same_action_count_1d": len(same_1d),
            "same_action_count_7d": len(same_7d),
            "same_action_count_30d": len(same_30d),
            "device_action_count_1d": len(device_1d),
            "device_action_count_7d": len(device_7d),
            "distinct_days_same_action_7d": len({row.local_date for row in same_7d}),
            "distinct_days_same_action_30d": len({row.local_date for row in same_30d}),
            "recent_same_action_frequency": _safe_ratio(len(same_7d), 7),
            "same_action_recency_minutes": round(same_recency, 6) if same_recency is not None else None,
            "same_device_recency_minutes": round(device_recency, 6) if device_recency is not None else None,
            "target_event_id": target.dataset_event_id,
            "target_next_device_id_pseudo": target.device_id_pseudo,
            "target_next_device_type": target.device_type,
            "target_next_capability": target.capability,
            "target_next_normalized_action": target.normalized_action,
            "target_next_normalized_value": target.normalized_value,
            "target_minutes_until_next_action": round((target.requested_at_utc - cutoff).total_seconds() / 60.0, 6),
        })
    return output


def _candidate_groups(events: list[ScheduleOpportunityEvent], config: BaselineConfig) -> dict[tuple, list[ScheduleOpportunityEvent]]:
    selected = _local_window(events, config)
    groups: dict[tuple, list[ScheduleOpportunityEvent]] = defaultdict(list)
    for row in selected:
        allowed_sources = ("REAL_CONTROLLER",) if config.validation_mode != "OWNER_BEHAVIOR_VALIDATION" else ("REAL_CONTROLLER", "SIMULATOR")
        if (row.origin == "DIRECT_MANUAL_OWNER" and row.outcome == "SUCCESS"
                and row.data_environment in (config.allowed_data_environments or ())
                and row.physical_source in allowed_sources):
            groups[_key(row)].append(row)
    return groups


def build_schedule_opportunity_features(
    events: Iterable[ScheduleOpportunityEvent],
    property_id_pseudo: str,
    config: BaselineConfig | None = None,
) -> list[dict]:
    """Project the frozen routine detector candidates into feature rows."""
    ordered = _ordered_events(events, property_id_pseudo)
    if not ordered:
        return []
    config = config or BaselineConfig(
        validation_mode=("PRODUCTION" if all(row.data_environment == "PRODUCTION" and row.physical_source == "REAL_CONTROLLER" for row in ordered)
                          else "OWNER_BEHAVIOR_VALIDATION"),
        allowed_data_environments=(("PRODUCTION",) if all(row.data_environment == "PRODUCTION" and row.physical_source == "REAL_CONTROLLER" for row in ordered)
                                   else ("DEVELOPMENT",)),
    )
    baseline = detect_routines(ordered, config)
    groups = _candidate_groups(ordered, config)
    overall_latest = max(row.local_date for row in ordered)
    output: list[dict] = []
    for candidate in baseline.candidates:
        key = (
            candidate["property_id_pseudo"], candidate["room_id_pseudo"], candidate["device_id_pseudo"],
            candidate["capability"], candidate["normalized_action"], candidate["normalized_value"],
        )
        group = groups.get(key, [])
        dates = {row.local_date for row in group}
        weekday_rows = [row for row in group if not row.is_weekend]
        weekend_rows = [row for row in group if row.is_weekend]
        weekday_consistency = _safe_ratio(Counter(row.day_of_week for row in weekday_rows).most_common(1)[0][1], len(weekday_rows)) if weekday_rows else 0.0
        weekend_consistency = _safe_ratio(Counter(row.day_of_week for row in weekend_rows).most_common(1)[0][1], len(weekend_rows)) if weekend_rows else 0.0
        recent_cutoff = max(dates) - timedelta(days=6)
        recent = [row for row in group if row.local_date >= recent_cutoff]
        historical_frequency = len(group) / max((max(dates) - min(dates)).days + 1, 1)
        recent_frequency = len(recent) / 7.0
        output.append({
            "feature_row_id": stable_id(SCHEDULE_FEATURE_VERSION, property_id_pseudo, candidate["candidate_key"]),
            "property_id_pseudo": property_id_pseudo,
            "room_id_pseudo": candidate["room_id_pseudo"],
            "device_id_pseudo": candidate["device_id_pseudo"],
            "capability": candidate["capability"],
            "normalized_action": candidate["normalized_action"],
            "normalized_value": candidate["normalized_value"],
            "property_timezone": candidate["property_timezone"],
            "occurrence_count": len(group),
            "distinct_local_days": len(dates),
            "representative_local_time": candidate["recommended_local_time"],
            "circular_time_dispersion_minutes": candidate["time_dispersion_minutes"],
            "occurrence_ratio": candidate["occurrence_ratio"],
            "days_since_last_occurrence": (overall_latest - max(dates)).days,
            "recent_occurrence_count": len(recent),
            "weekday_consistency": weekday_consistency,
            "weekend_consistency": weekend_consistency,
            "recent_vs_historical_frequency": round(recent_frequency / historical_frequency, 6) if historical_frequency else 0.0,
            "routine_strength": candidate["routine_strength"],
            "observation_window_days": config.observation_window_days,
            "eligibility_state": candidate["eligibility_state"],
            "abstention_reason": candidate["abstention_reason"],
            "recommendation_target": "ROUTINE_PERSISTENCE",
        })
    return output


def _table(rows: list[dict], schema: pa.Schema) -> pa.Table:
    try:
        table = pa.Table.from_pylist(rows, schema=schema)
    except (pa.ArrowException, TypeError, ValueError) as error:
        raise FeatureBuildError("FEATURE_SCHEMA_VALIDATION_FAILED") from error
    if len(table) != len(rows):
        raise FeatureBuildError("FEATURE_ROW_COUNT_MISMATCH")
    return table


def _validate_rows(table: pa.Table, *, property_id_pseudo: str) -> None:
    if table.schema.field("property_id_pseudo").nullable:
        raise FeatureBuildError("FEATURE_SCHEMA_NULLABILITY_INVALID")
    if any(value != property_id_pseudo for value in table.column("property_id_pseudo").to_pylist()):
        raise FeatureBuildError("PROPERTY_ISOLATION_VIOLATION")
    ids = table.column("feature_row_id").to_pylist()
    if len(ids) != len(set(ids)):
        raise FeatureBuildError("DUPLICATE_FEATURE_ROW_ID")
    for name in ("hour_sin", "hour_cos", "dow_sin", "dow_cos"):
        if name in table.column_names and any(value is not None and not math.isfinite(float(value)) for value in table.column(name).to_pylist()):
            raise FeatureBuildError("NON_FINITE_FEATURE")


def _content_checksum(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_feature_artifact(
    table: pa.Table,
    output: Path,
    *,
    family: str,
    feature_version: str,
    property_id_pseudo: str,
    source_dataset_version: str,
    source_snapshot_checksum: str,
    source_schema_version: str,
    validation_mode: str,
    observation_start: datetime | None,
    observation_end: datetime | None,
    generation_config: dict,
) -> FeatureManifest:
    """Write a new immutable Parquet artifact and its validated sidecar."""
    _validate_rows(table, property_id_pseudo=property_id_pseudo)
    output = Path(output)
    metadata_path = output.with_suffix(".metadata.json")
    if output.exists() or metadata_path.exists():
        raise FeatureBuildError("FEATURE_ARTIFACT_EXISTS")
    output.parent.mkdir(parents=True, exist_ok=True)
    import tempfile
    with tempfile.NamedTemporaryFile(prefix=f".{output.name}.", suffix=".tmp", dir=output.parent, delete=False) as tmp:
        temp_path = Path(tmp.name)
    try:
        pq.write_table(table, temp_path, compression="zstd", version="2.6", use_dictionary=False)
        content_checksum = _content_checksum(temp_path)
        manifest = FeatureManifest(
            feature_family=family,
            feature_version=feature_version,
            property_id_pseudo=property_id_pseudo,
            source_dataset_version=source_dataset_version,
            source_snapshot_checksum=source_snapshot_checksum,
            schema_version=FEATURE_SCHEMA_VERSION,
            schema_checksum=schema_checksum(table.schema),
            content_checksum=content_checksum,
            row_count=len(table),
            observation_start=observation_start,
            observation_end=observation_end,
            created_at=utc_now(),
            point_in_time_correct=True,
            data_policy="READ_ONLY_IMMUTABLE_SNAPSHOT",
            validation_mode=validation_mode,
            generation_config={**generation_config, "source_schema_version": source_schema_version},
        )
        temp_metadata = metadata_path.with_suffix(metadata_path.suffix + ".tmp")
        temp_metadata.write_text(json_dumps(manifest.model_dump(mode="json")), encoding="utf-8")
        temp_path.replace(output)
        temp_metadata.replace(metadata_path)
        return manifest
    finally:
        if temp_path.exists():
            temp_path.unlink()


def json_dumps(payload: dict) -> str:
    import json
    return json.dumps(payload, indent=2, sort_keys=True, default=str) + "\n"


def build_and_write_next_action(
    events: Iterable[ScheduleOpportunityEvent], *, property_id_pseudo: str,
    output: Path, source_snapshot: Path, source_metadata: dict,
) -> tuple[FeatureManifest, dict]:
    event_list = list(events)
    rows = build_next_action_features(event_list, property_id_pseudo=property_id_pseudo)
    table = _table(rows, next_action_arrow_schema())
    _validate_rows(table, property_id_pseudo=property_id_pseudo)
    ordered = sorted(event_list, key=lambda row: (row.requested_at_utc, row.dataset_event_id))
    return write_feature_artifact(
        table, output, family="NEXT_ACTION", feature_version=NEXT_ACTION_FEATURE_VERSION,
        property_id_pseudo=property_id_pseudo,
        source_dataset_version=str(source_metadata.get("dataset_version", "UNKNOWN")),
        source_snapshot_checksum=source_checksum(source_snapshot, source_metadata),
        source_schema_version=str(source_metadata.get("schema_version", "UNKNOWN")),
        validation_mode=str(source_metadata.get("validation_mode", "UNKNOWN")),
        observation_start=ordered[0].requested_at_utc if ordered else None,
        observation_end=ordered[-1].requested_at_utc if ordered else None,
        generation_config={"contract": NEXT_ACTION_FEATURE_VERSION, "point_in_time_boundary": "prior_event_timestamp"},
    ), {"events": len(ordered), "derived_examples": len(rows), "target_classes": len({(row["target_next_device_id_pseudo"], row["target_next_capability"], row["target_next_normalized_action"]) for row in rows})}


def build_and_write_schedule_opportunity(
    events: Iterable[ScheduleOpportunityEvent], *, property_id_pseudo: str,
    output: Path, source_snapshot: Path, source_metadata: dict, config: BaselineConfig | None = None,
) -> tuple[FeatureManifest, dict]:
    event_list = list(events)
    rows = build_schedule_opportunity_features(event_list, property_id_pseudo=property_id_pseudo, config=config)
    table = _table(rows, schedule_opportunity_arrow_schema())
    _validate_rows(table, property_id_pseudo=property_id_pseudo)
    ordered = sorted(event_list, key=lambda row: (row.requested_at_utc, row.dataset_event_id))
    manifest = write_feature_artifact(
        table, output, family="SCHEDULE_OPPORTUNITY", feature_version=SCHEDULE_FEATURE_VERSION,
        property_id_pseudo=property_id_pseudo,
        source_dataset_version=str(source_metadata.get("dataset_version", "UNKNOWN")),
        source_snapshot_checksum=source_checksum(source_snapshot, source_metadata),
        source_schema_version=str(source_metadata.get("schema_version", "UNKNOWN")),
        validation_mode=str(source_metadata.get("validation_mode", "UNKNOWN")),
        observation_start=ordered[0].requested_at_utc if ordered else None,
        observation_end=ordered[-1].requested_at_utc if ordered else None,
        generation_config={"contract": SCHEDULE_FEATURE_VERSION, "baseline_thresholds_frozen": True},
    )
    return manifest, {"candidate_count": len(rows), "stable_candidate_count": len(rows), "recommendation_target": "ROUTINE_PERSISTENCE"}
