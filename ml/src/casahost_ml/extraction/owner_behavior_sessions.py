from __future__ import annotations

"""Bounded, privacy-safe segmentation of historical Owner-behavior evidence.

R3.4A deliberately stops before approval.  This module reads historical
DeviceCommands, removes known non-manual/failed/unsupported rows, and emits
small local-time activity sessions for explicit human review.  It never
changes PostgreSQL provenance and it never admits a row to extraction.
"""

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from statistics import median
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from casahost_ml.config import PipelineConfig
from casahost_ml.extraction.normalize import normalize_action
from casahost_ml.extraction.postgres import _connect, _schema_inventory
from casahost_ml.extraction.pseudonymize import pseudonym
from casahost_ml.extraction.review_identity import command_fingerprint, review_scope_fingerprint
from casahost_ml.features.time import local_time_features


# This is a SELECT-only query.  Raw request IDs and operational IDs are kept
# in memory only so test/script signals and bounded scopes can be calculated;
# they are never included in the review JSON.
SESSION_ROWS_SQL = """
SELECT c.id AS command_id,
       c.controllable_device_id AS device_id,
       d.controller_node_id,
       d.property_id,
       d.room_id,
       d.device_type,
       d.display_name AS device_name,
       c.capability_code,
       c.parameters,
       c.requested_at,
       c.status,
       c.requested_by_user_id,
       c.scene_execution_id,
       se.origin_schedule_run_id,
       se.origin_rule_execution_id,
       c.request_id,
       c.data_environment,
       c.physical_source,
       p.timezone,
       cap.allowed_values_json,
       cap.min_value,
       cap.max_value,
       cn.controller_type,
       cn.physical_source AS controller_physical_source
FROM device_commands c
JOIN controllable_devices d ON d.id = c.controllable_device_id
JOIN housings p ON p.id = d.property_id
LEFT JOIN device_capabilities cap
       ON cap.controllable_device_id = d.id
      AND cap.capability_code = c.capability_code
LEFT JOIN controller_nodes cn ON cn.id = d.controller_node_id
LEFT JOIN scene_executions se ON se.id = c.scene_execution_id
WHERE (%s::timestamptz IS NULL OR c.requested_at >= %s::timestamptz)
  AND (%s::timestamptz IS NULL OR c.requested_at < %s::timestamptz)
ORDER BY d.property_id, d.id, d.controller_node_id, c.capability_code,
         c.requested_at, c.id
"""

# A pre-V29 database may not have the additive provenance/environment columns
# introduced by V29.  These sentinels are emitted only by the compatibility
# query and are never treated as real provenance values.
MISSING_PROVENANCE_SCHEMA = "__MISSING_PROVENANCE_SCHEMA__"


def _select_column(alias: str, column: str, columns: set[str], fallback: str) -> str:
    return f"{alias}.{column}" if column in columns else fallback


def build_session_rows_sql(inventory: dict[str, set[str]]) -> str:
    """Build the SELECT-only session query for the observed schema.

    V18 stores Schedule/Rule lineage on ``scene_executions``.  V29 adds
    environment, physical-source, and Property-timezone columns.  Missing
    additive fields therefore become explicit UNKNOWN/NULL values instead of
    producing UndefinedColumn or guessing historical provenance.
    """
    command_columns = inventory.get("device_commands", set())
    housing_columns = inventory.get("housings", set())
    capability_columns = inventory.get("device_capabilities", set())
    controller_columns = inventory.get("controller_nodes", set())
    scene_columns = inventory.get("scene_executions", set())

    command_scene = _select_column("c", "scene_execution_id", command_columns, "NULL::bigint")
    if "scene_execution_id" in command_columns and scene_columns:
        schedule_lineage = (
            "se.origin_schedule_run_id"
            if "origin_schedule_run_id" in scene_columns else "NULL::bigint"
        )
        rule_lineage = (
            "se.origin_rule_execution_id"
            if "origin_rule_execution_id" in scene_columns else "NULL::bigint"
        )
        scene_join = "LEFT JOIN scene_executions se ON se.id = c.scene_execution_id"
    else:
        # Without the established SceneExecution relationship, direct/manual
        # provenance cannot be proven.  _parse_commands fails closed on this
        # marker rather than treating requested_by_user_id as sufficient.
        schedule_lineage = f"'{MISSING_PROVENANCE_SCHEMA}'"
        rule_lineage = "NULL::bigint"
        scene_join = ""

    requested_by = _select_column("c", "requested_by_user_id", command_columns, "NULL::bigint")
    request_id = _select_column("c", "request_id", command_columns, "NULL::text")
    environment = _select_column("c", "data_environment", command_columns, "'UNKNOWN'")
    physical_source = _select_column("c", "physical_source", command_columns, "'UNKNOWN'")
    property_timezone = _select_column("p", "timezone", housing_columns, "NULL::text")
    controller_source = _select_column("cn", "physical_source", controller_columns, "'UNKNOWN'")

    # The V10 capability table is stable, but retain safe NULL projections if
    # an older/partial schema omits one of its optional bounds.
    allowed_values = _select_column("cap", "allowed_values_json", capability_columns, "NULL::text")
    min_value = _select_column("cap", "min_value", capability_columns, "NULL::numeric")
    max_value = _select_column("cap", "max_value", capability_columns, "NULL::numeric")
    capability_join = (
        "LEFT JOIN device_capabilities cap "
        "ON cap.controllable_device_id = d.id "
        "AND cap.capability_code = c.capability_code"
        if capability_columns else ""
    )
    return f"""
SELECT c.id AS command_id,
       c.controllable_device_id AS device_id,
       d.controller_node_id,
       d.property_id,
       d.room_id,
       d.device_type,
       d.display_name AS device_name,
       c.capability_code,
       c.parameters,
       c.requested_at,
       c.status,
       {requested_by},
       {command_scene},
       {schedule_lineage},
       {rule_lineage},
       {request_id},
       {environment},
       {physical_source},
       {property_timezone},
       {allowed_values},
       {min_value},
       {max_value},
       cn.controller_type,
       {controller_source}
FROM device_commands c
JOIN controllable_devices d ON d.id = c.controllable_device_id
JOIN housings p ON p.id = d.property_id
{capability_join}
LEFT JOIN controller_nodes cn ON cn.id = d.controller_node_id
{scene_join}
WHERE (%s::timestamptz IS NULL OR c.requested_at >= %s::timestamptz)
  AND (%s::timestamptz IS NULL OR c.requested_at < %s::timestamptz)
ORDER BY d.property_id, d.id, d.controller_node_id, c.capability_code,
         c.requested_at, c.id
"""


def session_rows_sql(cursor) -> str:
    """Return a schema-compatible query after a read-only inventory SELECT.

    The fallback is kept for lightweight test cursors that do not implement
    information_schema.  Real PostgreSQL connections always receive the
    compatibility query built from the live inventory.
    """
    # Lightweight test doubles generally do not expose a psycopg connection;
    # keep their single-result behavior deterministic without consuming the
    # result that represents the session rows.
    if not hasattr(cursor, "connection"):
        return SESSION_ROWS_SQL
    try:
        inventory = _schema_inventory(cursor)
        if inventory.get("device_commands"):
            return build_session_rows_sql(inventory)
    except (AttributeError, TypeError, ValueError):
        # Test doubles may return data rows for every fetchall call.  Do not
        # turn that harness limitation into a production schema decision.
        pass
    return SESSION_ROWS_SQL


@dataclass(frozen=True)
class _Command:
    command_id: int
    property_id: int
    room_id: int | None
    device_id: int
    controller_node_id: int
    device_name: str
    device_type: str
    capability: str
    normalized_action: str
    normalized_value: str | None
    requested_at_utc: datetime
    local_datetime: datetime
    local_date: date
    property_timezone: str
    request_id_pattern: bool
    data_environment: str
    physical_source: str
    controller_type: str | None
    controller_physical_source: str

    @property
    def action_token(self) -> str:
        return self.normalized_action + (
            f"={self.normalized_value}" if self.normalized_value is not None else ""
        )

    @property
    def scope_key(self) -> tuple[int, int, int, str]:
        # Capability is intentionally retained in the activity scope; the
        # baseline later keeps normalized actions/values as separate keys.
        return (self.property_id, self.device_id, self.controller_node_id, self.capability)


class SessionGapRule(BaseModel):
    """Auditable rule derived from observed same-local-date gaps."""

    model_config = ConfigDict(extra="forbid")

    method: str
    threshold_seconds: float = Field(gt=0)
    sample_count: int = Field(ge=0)
    minimum_seconds: float | None = None
    median_seconds: float | None = None
    p90_seconds: float | None = None
    maximum_seconds: float | None = None
    guardrails: str


class OwnerBehaviorSession(BaseModel):
    """Compact human-review row; operational scope is excluded from JSON."""

    model_config = ConfigDict(extra="forbid")

    subgroup_id: str = Field(min_length=1, max_length=32)
    parent_group: Literal["A", "B", "C", "D"]
    parent_group_id: str = Field(min_length=1, max_length=128, exclude=True)
    device_name: str = Field(min_length=1, max_length=255)
    device_type: str = Field(min_length=1, max_length=50)
    capability: str = Field(min_length=1, max_length=64)
    property_timezone: str = Field(min_length=1, max_length=64)
    local_date: date
    local_start_time: str = Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$")
    local_end_time: str = Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$")
    duration_seconds: float = Field(ge=0)
    duration: str
    successful_direct_manual_command_count: int = Field(ge=1)
    action_value_distribution: dict[str, int]
    median_inter_command_seconds: float | None = Field(default=None, ge=0)
    shortest_inter_command_seconds: float | None = Field(default=None, ge=0)
    longest_inter_command_seconds: float | None = Field(default=None, ge=0)
    burst_indicator: bool
    repeated_alternating_pattern_indicator: bool
    known_automated_lineage: Literal["ALREADY_EXCLUDED"] = "ALREADY_EXCLUDED"
    known_test_script_evidence: Literal["YES", "NO", "UNKNOWN"]
    data_environments: list[str] = Field(default_factory=list)
    physical_sources: list[str] = Field(default_factory=list)
    controller_physical_sources: list[str] = Field(default_factory=list)
    likely_interaction_character: Literal["NORMAL_USAGE", "TEST_LIKE", "AMBIGUOUS"]
    owner_decision: Literal["REQUIRED"] = "REQUIRED"
    # A reviewer must be able to approve exactly this slice later.  These
    # fields are intentionally hidden from the human-facing report.
    property_id: int = Field(gt=0, exclude=True)
    device_id: int = Field(gt=0, exclude=True)
    controller_node_id: int = Field(gt=0, exclude=True)
    capability_code: str = Field(min_length=1, max_length=64, exclude=True)
    from_utc: datetime = Field(exclude=True)
    to_utc: datetime = Field(exclude=True)
    # The A-02 style subgroup id is presentation-only.  These opaque values
    # make the reviewed scope reproducible without exposing operational ids.
    review_scope_fingerprint: str = Field(pattern=r"^[0-9a-f]{64}$")
    reviewed_command_fingerprints: list[str] = Field(default_factory=list)

    def public_dict(self) -> dict[str, Any]:
        return self.model_dump(mode="json", exclude={
            "parent_group_id", "property_id", "device_id", "controller_node_id",
            "capability_code", "from_utc", "to_utc",
        })

    def manifest_scope(self) -> dict[str, Any]:
        """Return a bounded exclusive range for a future explicit approval."""
        return {
            "property_id": self.property_id,
            "device_id": self.device_id,
            "controller_node_id": self.controller_node_id,
            "capability_code": self.capability_code,
            "from_utc": self.from_utc.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
            "to_utc": self.to_utc.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
            "review_scope_fingerprint": self.review_scope_fingerprint,
            "reviewed_command_fingerprints": list(self.reviewed_command_fingerprints),
        }


@dataclass(frozen=True)
class SessionSegmentationResult:
    sessions: list[OwnerBehaviorSession]
    report: dict[str, Any]


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("requested_at must be timezone-aware")
    return value.astimezone(timezone.utc)


def _quantile(values: list[float], probability: float) -> float:
    if not values:
        raise ValueError("quantile requires values")
    ordered = sorted(values)
    position = (len(ordered) - 1) * probability
    lower = int(position)
    upper = min(lower + 1, len(ordered) - 1)
    fraction = position - lower
    return ordered[lower] + (ordered[upper] - ordered[lower]) * fraction


def derive_session_gap_rule(commands: list[_Command]) -> SessionGapRule:
    """Derive a conservative gap from observed same-day command intervals.

    Overnight gaps are not useful for session detection.  The threshold is
    three times the observed median same-local-date interval, with explicit
    two-minute/fifteen-minute guardrails.  The report includes the complete
    distribution so the rule can be reviewed rather than treated as a tuned
    production threshold.
    """
    by_scope: dict[tuple[int, int, int, str], list[_Command]] = defaultdict(list)
    for command in commands:
        by_scope[command.scope_key].append(command)
    gaps: list[float] = []
    for scoped in by_scope.values():
        scoped.sort(key=lambda item: (item.local_datetime, item.command_id))
        for previous, current in zip(scoped, scoped[1:]):
            if previous.local_date != current.local_date:
                continue
            interval = (current.local_datetime - previous.local_datetime).total_seconds()
            if interval > 0:
                gaps.append(interval)
    if not gaps:
        return SessionGapRule(
            method="FALLBACK_NO_SAME_LOCAL_DATE_GAPS",
            threshold_seconds=300.0,
            sample_count=0,
            guardrails="fallback 5 minutes; no same-local-date interval was observed",
        )
    med = median(gaps)
    p90 = _quantile(gaps, 0.90)
    threshold = max(120.0, min(900.0, 3.0 * med))
    return SessionGapRule(
        method="THREE_TIMES_MEDIAN_SAME_LOCAL_DATE_GAP",
        threshold_seconds=round(threshold, 3),
        sample_count=len(gaps),
        minimum_seconds=round(min(gaps), 3),
        median_seconds=round(med, 3),
        p90_seconds=round(p90, 3),
        maximum_seconds=round(max(gaps), 3),
        guardrails="clamped to 120 seconds minimum and 900 seconds maximum; not production-optimized",
    )


def _test_pattern(request_id: Any) -> bool:
    if request_id is None:
        return False
    text = str(request_id).lower()
    return any(token in text for token in ("test", "fixture", "seed", "load", "script", "wokwi", "velxio", "sim"))


def _duration_label(seconds: float) -> str:
    if seconds < 60:
        return f"{round(seconds)} sec"
    minutes = seconds / 60
    if minutes < 60:
        return f"{round(minutes, 1):g} min"
    return f"{int(minutes // 60)}h {int(round(minutes % 60)):02d}m"


def _interaction_character(commands: list[_Command], burst: bool, alternating: bool) -> Literal["NORMAL_USAGE", "TEST_LIKE", "AMBIGUOUS"]:
    explicit_test = any(command.request_id_pattern for command in commands)
    if explicit_test or (burst and alternating):
        return "TEST_LIKE"
    if not burst and len(commands) <= 6 and len({command.action_token for command in commands}) >= 1:
        return "NORMAL_USAGE"
    return "AMBIGUOUS"


def _build_session(commands: list[_Command], parent_group: str, parent_group_id: str,
                   index: int) -> OwnerBehaviorSession:
    commands = sorted(commands, key=lambda item: (item.local_datetime, item.command_id))
    first, last = commands[0], commands[-1]
    intervals = [
        (current.local_datetime - previous.local_datetime).total_seconds()
        for previous, current in zip(commands, commands[1:])
    ]
    tokens = [command.action_token for command in commands]
    alternating = (
        len(tokens) >= 3
        and len(set(tokens)) >= 2
        and all(left != right for left, right in zip(tokens, tokens[1:]))
        and any(tokens[i] == tokens[i + 2] for i in range(len(tokens) - 2))
    )
    burst = any(interval <= 5.0 for interval in intervals) or (
        len(commands) >= 5 and (median(intervals) if intervals else 0) <= 10.0
    )
    test_evidence = "YES" if any(command.request_id_pattern for command in commands) else (
        "NO" if all(command.data_environment == "PRODUCTION" and command.physical_source == "REAL_CONTROLLER" for command in commands)
        else "UNKNOWN"
    )
    distribution = Counter(command.action_token for command in commands)
    from_utc = first.requested_at_utc
    # Exclusive upper bound includes the final observed row without widening
    # the approval scope into the following session.
    to_utc = last.requested_at_utc + timedelta(microseconds=1)
    reviewed_command_fingerprints = [command_fingerprint(command) for command in commands]
    identity_payload = {
        "property_id": first.property_id,
        "device_id": first.device_id,
        "controller_node_id": first.controller_node_id,
        "capability_code": first.capability,
        "from_utc": from_utc,
        "to_utc": to_utc,
        "local_date": first.local_date.isoformat(),
        "local_start_time": first.local_datetime.strftime("%H:%M:%S"),
        "local_end_time": last.local_datetime.strftime("%H:%M:%S"),
        "successful_direct_manual_command_count": len(commands),
        "action_value_distribution": dict(sorted(distribution.items())),
        "reviewed_command_fingerprints": reviewed_command_fingerprints,
    }
    return OwnerBehaviorSession(
        subgroup_id=f"{parent_group}-{index:02d}",
        parent_group=parent_group, parent_group_id=parent_group_id,
        device_name=first.device_name, device_type=first.device_type,
        capability=first.capability, property_timezone=first.property_timezone,
        local_date=first.local_date,
        local_start_time=first.local_datetime.strftime("%H:%M:%S"),
        local_end_time=last.local_datetime.strftime("%H:%M:%S"),
        duration_seconds=round(max(0.0, (last.local_datetime - first.local_datetime).total_seconds()), 3),
        duration=_duration_label(max(0.0, (last.local_datetime - first.local_datetime).total_seconds())),
        successful_direct_manual_command_count=len(commands),
        action_value_distribution=dict(sorted(distribution.items())),
        median_inter_command_seconds=round(median(intervals), 3) if intervals else None,
        shortest_inter_command_seconds=round(min(intervals), 3) if intervals else None,
        longest_inter_command_seconds=round(max(intervals), 3) if intervals else None,
        burst_indicator=burst,
        repeated_alternating_pattern_indicator=alternating,
        known_test_script_evidence=test_evidence,
        data_environments=sorted({command.data_environment for command in commands}),
        physical_sources=sorted({command.physical_source for command in commands}),
        controller_physical_sources=sorted({command.controller_physical_source for command in commands}),
        likely_interaction_character=_interaction_character(commands, burst, alternating),
        property_id=first.property_id, device_id=first.device_id,
        controller_node_id=first.controller_node_id, capability_code=first.capability,
        from_utc=from_utc, to_utc=to_utc,
        review_scope_fingerprint=review_scope_fingerprint(identity_payload),
        reviewed_command_fingerprints=reviewed_command_fingerprints,
    )


def _split_group(commands: list[_Command], threshold_seconds: float) -> list[list[_Command]]:
    """Split one capability scope into date/session-bounded command lists."""
    ordered = sorted(commands, key=lambda item: (item.local_datetime, item.command_id))
    segments: list[list[_Command]] = []
    current: list[_Command] = []
    for command in ordered:
        previous = current[-1] if current else None
        gap = (command.local_datetime - previous.local_datetime).total_seconds() if previous else None
        if previous is not None and (
            command.local_date != previous.local_date
            or (gap is not None and gap > threshold_seconds)
        ):
            segments.append(current)
            current = []
        current.append(command)
    if current:
        segments.append(current)
    return segments


def _parse_commands(rows: list[Any]) -> tuple[list[_Command], Counter[str], int]:
    commands: list[_Command] = []
    exclusions: Counter[str] = Counter()
    direct_candidates = 0
    for row in rows:
        if len(row) >= 24:
            (command_id, device_id, controller_node_id, property_id, room_id, device_type,
             device_name, capability, parameters, requested_at, status, requested_by_user_id,
             scene_execution_id, origin_schedule_run_id, origin_rule_execution_id, request_id,
             data_environment, physical_source, property_timezone, allowed_values_json,
             min_value, max_value, controller_type, controller_physical_source) = row[:24]
        else:
            (command_id, device_id, controller_node_id, property_id, room_id, device_type,
             device_name, capability, parameters, requested_at, status, requested_by_user_id,
             scene_execution_id, request_id, data_environment, physical_source, property_timezone,
             allowed_values_json, min_value, max_value, controller_type, controller_physical_source) = row
            origin_schedule_run_id = None
            origin_rule_execution_id = None
        if scene_execution_id is not None:
            exclusions["AUTOMATED_SCENE_LINEAGE"] += 1
            continue
        if origin_schedule_run_id == MISSING_PROVENANCE_SCHEMA:
            exclusions["UNKNOWN_PROVENANCE_SCHEMA"] += 1
            continue
        if origin_schedule_run_id is not None:
            exclusions["AUTOMATED_SCHEDULE_LINEAGE"] += 1
            continue
        if origin_rule_execution_id is not None:
            exclusions["AUTOMATED_RULE_LINEAGE"] += 1
            continue
        if requested_by_user_id is None:
            exclusions["UNKNOWN_PROVENANCE"] += 1
            continue
        direct_candidates += 1
        if str(status).upper() != "SUCCESS":
            exclusions["FAILED_OR_NON_SUCCESS"] += 1
            continue
        if not requested_at:
            exclusions["UNKNOWN_TIMESTAMP"] += 1
            continue
        if not property_timezone:
            exclusions["UNKNOWN_TIMEZONE"] += 1
            continue
        try:
            requested_utc = _as_utc(requested_at)
            features = local_time_features(requested_utc, str(property_timezone))
            normalized = normalize_action(str(capability), parameters, {
                "allowed_values_json": allowed_values_json,
                "min_value": min_value, "max_value": max_value,
            })
        except (TypeError, ValueError, KeyError):
            exclusions["UNKNOWN_TIMEZONE"] += 1
            continue
        if normalized[0] is None:
            exclusions[str(normalized[1])] += 1
            continue
        action, value = normalized
        commands.append(_Command(
            command_id=int(command_id), property_id=int(property_id),
            room_id=int(room_id) if room_id is not None else None,
            device_id=int(device_id), controller_node_id=int(controller_node_id),
            device_name=str(device_name or "Unnamed device"), device_type=str(device_type or "UNKNOWN"),
            capability=str(capability).upper(), normalized_action=action,
            normalized_value=value, requested_at_utc=requested_utc,
            local_datetime=features["local_datetime"], local_date=features["local_date"],
            property_timezone=str(property_timezone),
            request_id_pattern=_test_pattern(request_id),
            data_environment=str(data_environment or "UNKNOWN").upper(),
            physical_source=str(physical_source or "UNKNOWN").upper(),
            controller_type=str(controller_type) if controller_type is not None else None,
            controller_physical_source=str(controller_physical_source or "UNKNOWN").upper(),
        ))
    return commands, exclusions, direct_candidates


def segment_owner_behavior_sessions(config: PipelineConfig, parent_group_limit: int = 4,
                                    max_sessions: int | None = None) -> SessionSegmentationResult:
    """Read historical commands and create bounded review sessions."""
    if parent_group_limit < 1 or parent_group_limit > 4:
        raise ValueError("parent_group_limit must be between 1 and 4")
    with _connect(config) as connection:
        with connection.cursor() as cursor:
            cursor.execute(session_rows_sql(cursor), (
                config.observation_start, config.observation_start,
                config.observation_end, config.observation_end,
            ))
            rows = cursor.fetchall()
    commands, exclusions, direct_candidates = _parse_commands(rows)
    grouped: dict[tuple[int, int, int, str], list[_Command]] = defaultdict(list)
    for command in commands:
        grouped[command.scope_key].append(command)
    ordered_groups = sorted(grouped.items(), key=lambda item: (
        -len(item[1]), item[0]
    ))[:parent_group_limit]
    rule = derive_session_gap_rule([command for _, group in ordered_groups for command in group])
    sessions: list[OwnerBehaviorSession] = []
    group_reports: list[dict[str, Any]] = []
    # Keep pseudonymization scoped to the configured analytics key.  The
    # session path previously referenced an undefined ``key`` here, so a
    # datasource-backed review reached grouping and then failed with a
    # NameError before producing any bounded sessions.
    key = config.pseudonym_key.get_secret_value() if config.pseudonym_key else None
    for group_index, (scope, group) in enumerate(ordered_groups):
        group = sorted(group, key=lambda item: (item.local_datetime, item.command_id))
        property_id, device_id, controller_node_id, capability = scope
        parent_group_id = pseudonym("review-group", f"{property_id}|{device_id}|{controller_node_id}|{capability}", key)
        parent_label = chr(ord("A") + group_index) if group_index < 26 else f"G{group_index + 1}"
        segments = _split_group(group, rule.threshold_seconds)
        built = [
            _build_session(segment, parent_label, parent_group_id, index + 1)
            for index, segment in enumerate(segments)
        ]
        sessions.extend(built)
        group_reports.append({
            "parent_group": parent_label,
            "parent_group_id": parent_group_id,
            "device_name": group[0].device_name,
            "device_type": group[0].device_type,
            "capability": capability,
            "successful_direct_manual_commands": len(group),
            "local_dates": len({command.local_date for command in group}),
            "session_count": len(built),
        })
    sessions.sort(key=lambda item: (item.parent_group, item.local_date, item.local_start_time, item.subgroup_id))
    total_before_limit = len(sessions)
    if max_sessions is not None:
        if max_sessions < 1:
            raise ValueError("max_sessions must be positive")
        sessions = sessions[:max_sessions]
    report = {
        "review_mode": "OWNER_BEHAVIOR_SESSION_REVIEW",
        "policy": "OWNER_ATTESTED_OFFLINE_RESEARCH_ONLY",
        "timezone_rule": "Property IANA timezone converted before local date/time segmentation",
        "parent_group_limit": parent_group_limit,
        "session_gap_rule": rule.model_dump(mode="json"),
        "raw_rows": len(rows),
        "direct_manual_lineage_candidates": direct_candidates,
        "successful_normalized_direct_manual_rows": len(commands),
        "excluded_rows": int(sum(exclusions.values())),
        "exclusion_counts": dict(sorted(exclusions.items())),
        "parent_groups": group_reports,
        "subgroup_count": len(sessions),
        "subgroup_count_before_optional_limit": total_before_limit,
        "approval_required": True,
        "approved_scopes": 0,
        "unapproved_rows_admitted": 0,
        "manifest_status": "PENDING_REVIEW",
        "source_label": config.source_label,
        "observation_start": config.observation_start,
        "observation_end": config.observation_end,
    }
    return SessionSegmentationResult(sessions=sessions, report=report)


def review_session_report(result: SessionSegmentationResult) -> dict[str, Any]:
    """Build the safe review artifact; no approval or extraction occurs."""
    sessions = result.sessions
    action_dates: dict[tuple[str, str, str], set[date]] = defaultdict(set)
    for session in sessions:
        for action_token in session.action_value_distribution:
            action_dates[(session.parent_group, session.capability, action_token)].add(session.local_date)
    routine_keys = {key for key, dates in action_dates.items() if len(dates) >= 3}
    potential_routine = [
        session.subgroup_id for session in sessions
        if any((session.parent_group, session.capability, token) in routine_keys
               for token in session.action_value_distribution)
    ]
    likely_normal = sum(session.likely_interaction_character == "NORMAL_USAGE" for session in sessions)
    test_like = sum(session.likely_interaction_character == "TEST_LIKE" for session in sessions)
    ambiguous = sum(session.likely_interaction_character == "AMBIGUOUS" for session in sessions)
    return {
        **result.report,
        "subgroups": [session.public_dict() for session in result.sessions],
        "parent_group_status": {label: "PARTIAL" for label in ("A", "B", "C", "D")},
        "total_direct_manual_rows_reviewed": result.report["successful_normalized_direct_manual_rows"],
        "likely_normal_usage_count": likely_normal,
        "test_like_count": test_like,
        "ambiguous_count": ambiguous,
        "potential_routine_coverage": {
            "distinct_local_dates_represented": len({session.local_date for session in sessions}),
            "devices_actions": sorted({
                f"{session.device_type}:{session.capability}:{token}"
                for session in sessions for token in session.action_value_distribution
            }),
            "potential_routine_bearing_subgroups": potential_routine,
            "potential_non_routine_subgroups": [
                session.subgroup_id for session in sessions
                if session.subgroup_id not in potential_routine
            ],
        },
        "next_action": "OWNER_DECISION_REQUIRED_FOR_EVERY_SELECTED_SUBGROUP",
        "decision_values": ["YES", "NO", "UNSURE"],
        "unsure_is_approved": False,
    }
