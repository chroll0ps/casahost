from __future__ import annotations

"""Privacy-safe historical Owner-behavior review summaries.

This module is deliberately read-only.  It produces bounded groups that a
human can attest to, but it never changes operational provenance and it never
admits a row to production extraction.
"""

from collections import Counter
from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from casahost_ml.config import PipelineConfig
from casahost_ml.extraction.postgres import _connect
from casahost_ml.extraction.pseudonymize import pseudonym


# The query intentionally contains no Owner identity fields.  It groups by
# the concrete device/controller scope needed for a bounded review and joins
# lineage tables only to describe (and later exclude) automated children.
GROUP_SUMMARY_SQL = """
WITH command_rows AS (
    SELECT c.id AS command_id,
           c.controllable_device_id AS device_id,
           c.controller_node_id,
           d.property_id,
           d.room_id,
           d.display_name AS device_name,
           d.device_type,
           c.capability_code,
           c.requested_at,
           c.status,
           c.requested_by_user_id,
           c.scene_execution_id,
           c.request_id,
           c.data_environment,
           c.physical_source,
           h.timezone AS property_timezone,
           cn.controller_type,
           cn.physical_source AS controller_physical_source,
           se.origin_type AS scene_origin_type,
           se.origin_schedule_run_id,
           se.origin_rule_execution_id,
           LAG(c.requested_at) OVER (
               PARTITION BY d.property_id, c.controllable_device_id,
                            c.controller_node_id, c.capability_code
               ORDER BY c.requested_at, c.id
           ) AS previous_requested_at
    FROM device_commands c
    JOIN controllable_devices d ON d.id = c.controllable_device_id
    JOIN housings h ON h.id = d.property_id
    LEFT JOIN controller_nodes cn ON cn.id = c.controller_node_id
    LEFT JOIN scene_executions se ON se.id = c.scene_execution_id
    WHERE (%s::timestamptz IS NULL OR c.requested_at >= %s::timestamptz)
      AND (%s::timestamptz IS NULL OR c.requested_at < %s::timestamptz)
)
SELECT property_id,
       room_id,
       device_id,
       controller_node_id,
       device_name,
       device_type,
       capability_code,
       controller_type,
       controller_physical_source,
       property_timezone,
       MIN(requested_at) AS first_requested_at,
       MAX(requested_at) AS last_requested_at,
       COUNT(*) AS total_commands,
       COUNT(*) FILTER (WHERE scene_execution_id IS NULL AND requested_by_user_id IS NOT NULL
                             AND status = 'SUCCESS') AS successful_direct_manual_commands,
       COUNT(*) FILTER (WHERE scene_execution_id IS NOT NULL) AS scene_generated_count,
       COUNT(*) FILTER (WHERE origin_schedule_run_id IS NOT NULL) AS schedule_generated_count,
       COUNT(*) FILTER (WHERE origin_rule_execution_id IS NOT NULL
                             OR scene_origin_type = 'RULE') AS automation_generated_count,
       COUNT(*) FILTER (WHERE scene_execution_id IS NULL AND requested_by_user_id IS NOT NULL
                             AND status <> 'SUCCESS') AS failed_direct_manual_commands,
       COUNT(*) FILTER (WHERE previous_requested_at IS NOT NULL
                             AND requested_at - previous_requested_at <= INTERVAL '1 second') AS burst_rows,
       COUNT(DISTINCT CASE WHEN property_timezone IS NOT NULL AND btrim(property_timezone) <> ''
                           THEN (requested_at AT TIME ZONE property_timezone)::date END)
           AS distinct_local_dates,
       ARRAY_AGG(EXTRACT(HOUR FROM requested_at AT TIME ZONE property_timezone)::integer)
           FILTER (WHERE property_timezone IS NOT NULL AND btrim(property_timezone) <> ''
                         AND scene_execution_id IS NULL AND requested_by_user_id IS NOT NULL
                         AND status = 'SUCCESS')
           AS manual_local_hours,
       ARRAY_AGG(DISTINCT CASE
           WHEN lower(request_id) ~ '(test|fixture|seed|load|script|wokwi|velxio|sim)'
           THEN 'REQUEST_ID_PATTERN'
           END) FILTER (WHERE lower(request_id) ~ '(test|fixture|seed|load|script|wokwi|velxio|sim)')
           AS test_script_indicators,
       ARRAY_AGG(DISTINCT COALESCE(data_environment, 'UNKNOWN')) AS data_environments,
       ARRAY_AGG(DISTINCT COALESCE(physical_source, 'UNKNOWN')) AS physical_sources
FROM command_rows
GROUP BY property_id, room_id, device_id, controller_node_id, device_name,
         device_type, capability_code, controller_type, controller_physical_source,
         property_timezone
ORDER BY successful_direct_manual_commands DESC, property_id, device_id,
         controller_node_id, capability_code
LIMIT %s
"""


class OwnerBehaviorGroupSummary(BaseModel):
    """A review group with a private, bounded scope used only by the tool."""

    model_config = ConfigDict(extra="forbid")

    group_id: str = Field(min_length=1, max_length=128)
    property_id_pseudo: str
    room_id_pseudo: str | None = None
    device_id_pseudo: str
    device_name: str = Field(min_length=1, max_length=255)
    device_type: str = Field(min_length=1, max_length=50)
    capability: str = Field(min_length=1, max_length=64)
    controller_type: str | None = None
    controller_physical_source: str = "UNKNOWN"
    property_timezone: str | None = None
    first_requested_at_utc: datetime | None = None
    last_requested_at_utc: datetime | None = None
    distinct_local_dates: int = 0
    total_commands: int = 0
    successful_direct_manual_commands: int = 0
    failed_direct_manual_commands: int = 0
    scene_generated_count: int = 0
    schedule_generated_count: int = 0
    automation_generated_count: int = 0
    typical_local_hours: list[int] = Field(default_factory=list)
    burst_rows: int = 0
    known_test_script_indicators: list[str] = Field(default_factory=list)
    data_environments: list[str] = Field(default_factory=list)
    physical_sources: list[str] = Field(default_factory=list)
    # These are never included by public_dict(); they are required to produce
    # an explicit bounded manifest after a human approves a group.
    property_id: int = Field(gt=0, exclude=True)
    device_id: int = Field(gt=0, exclude=True)
    controller_node_id: int = Field(gt=0, exclude=True)
    capability_code: str = Field(min_length=1, max_length=64, exclude=True)

    def public_dict(self) -> dict[str, Any]:
        """Return the Owner-review view without operational scope IDs."""
        return self.model_dump(mode="json", exclude={
            "property_id", "device_id", "controller_node_id", "capability_code"
        })

    def manifest_scope(self, from_utc: datetime | None = None,
                       to_utc: datetime | None = None,
                       capability_code: str | None = None) -> dict[str, Any]:
        """Return a bounded scope for explicit attestation, never a wildcard."""
        start = from_utc or self.first_requested_at_utc
        end = to_utc
        if start is None:
            raise ValueError("a group with no timestamps cannot be approved")
        # A full-group default is an exclusive upper bound.  Preserve an
        # explicitly supplied review period exactly as entered.
        if end is None:
            if self.last_requested_at_utc is None:
                raise ValueError("a group with no timestamps cannot be approved")
            from datetime import timedelta
            end = self.last_requested_at_utc + timedelta(microseconds=1)
        start = start.astimezone(timezone.utc)
        end = end.astimezone(timezone.utc)
        if end <= start:
            raise ValueError("approval scope must have a positive time window")
        return {
            "property_id": self.property_id,
            "device_id": self.device_id,
            "controller_node_id": self.controller_node_id,
            "capability_code": (capability_code or self.capability_code).upper(),
            "from_utc": start.isoformat().replace("+00:00", "Z"),
            "to_utc": end.isoformat().replace("+00:00", "Z"),
        }


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None or value.utcoffset() is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _array(value: Any) -> list[Any]:
    if value is None:
        return []
    if isinstance(value, (list, tuple)):
        return [item for item in value if item is not None]
    return [value]


def summarize_owner_behavior_groups(config: PipelineConfig, limit: int = 4) -> list[OwnerBehaviorGroupSummary]:
    """Read at most ``limit`` deterministic, safe review groups from PostgreSQL."""
    if limit < 1 or limit > 100:
        raise ValueError("review group limit must be between 1 and 100")
    key = config.pseudonym_key.get_secret_value() if config.pseudonym_key else None
    with _connect(config) as connection:
        with connection.cursor() as cursor:
            cursor.execute(GROUP_SUMMARY_SQL, (
                config.observation_start, config.observation_start,
                config.observation_end, config.observation_end, limit,
            ))
            rows = cursor.fetchall()
    summaries: list[OwnerBehaviorGroupSummary] = []
    for row in rows:
        (property_id, room_id, device_id, controller_node_id, device_name,
         device_type, capability, controller_type, controller_source,
         property_timezone, first_requested, last_requested, total_commands,
         successful_manual, scene_count, schedule_count, automation_count,
         failed_manual, burst_rows, distinct_local_dates, manual_local_hours,
         test_indicators, environments, physical_sources) = row
        group_key = f"{property_id}|{device_id}|{controller_node_id}|{str(capability).upper()}"
        summaries.append(OwnerBehaviorGroupSummary(
            group_id=pseudonym("review-group", group_key, key),
            property_id_pseudo=pseudonym("property", int(property_id), key),
            room_id_pseudo=pseudonym("room", int(room_id), key) if room_id is not None else None,
            device_id_pseudo=pseudonym("device", int(device_id), key),
            device_name=str(device_name),
            device_type=str(device_type),
            capability=str(capability).upper(),
            controller_type=str(controller_type) if controller_type is not None else None,
            controller_physical_source=str(controller_source or "UNKNOWN").upper(),
            property_timezone=str(property_timezone) if property_timezone else None,
            first_requested_at_utc=_as_utc(first_requested),
            last_requested_at_utc=_as_utc(last_requested),
            distinct_local_dates=int(distinct_local_dates or 0),
            total_commands=int(total_commands or 0),
            successful_direct_manual_commands=int(successful_manual or 0),
            failed_direct_manual_commands=int(failed_manual or 0),
            scene_generated_count=int(scene_count or 0),
            schedule_generated_count=int(schedule_count or 0),
            automation_generated_count=int(automation_count or 0),
            typical_local_hours=[hour for hour, _ in sorted(
                Counter(int(item) for item in _array(manual_local_hours)).items(),
                key=lambda item: (-item[1], item[0]))[:4]],
            burst_rows=int(burst_rows or 0),
            known_test_script_indicators=sorted({str(item) for item in _array(test_indicators)}),
            data_environments=sorted({str(item).upper() for item in _array(environments)}),
            physical_sources=sorted({str(item).upper() for item in _array(physical_sources)}),
            property_id=int(property_id),
            device_id=int(device_id),
            controller_node_id=int(controller_node_id),
            capability_code=str(capability).upper(),
        ))
    return summaries


def review_summary_report(summaries: list[OwnerBehaviorGroupSummary], limit: int = 4) -> dict[str, Any]:
    """Build a safe report suitable for a reviewer; internal IDs are omitted."""
    selected = summaries[:limit]
    return {
        "review_mode": "OWNER_BEHAVIOR_VALIDATION",
        "policy": "OWNER_ATTESTED_OFFLINE_RESEARCH_ONLY",
        "group_count": len(selected),
        "groups": [summary.public_dict() for summary in selected],
        "approval_required": True,
        "manifest_status": "PENDING_REVIEW",
    }
