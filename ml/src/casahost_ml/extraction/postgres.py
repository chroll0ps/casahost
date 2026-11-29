from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Iterable

from casahost_ml.config import PipelineConfig
from casahost_ml.extraction.normalize import normalize_action
from casahost_ml.extraction.pseudonymize import pseudonym
from casahost_ml.features.time import local_time_features
from casahost_ml.extraction.legacy_manifest import LegacyValidationManifest, load_legacy_manifest
from casahost_ml.extraction.owner_behavior_manifest import (
    OwnerBehaviorValidationManifest,
    load_owner_behavior_manifest,
)
from casahost_ml.schemas import ScheduleOpportunityEvent


class ReadOnlyQueryError(RuntimeError):
    """Safe wrapper for a SELECT failure with query-stage diagnostics."""

    def __init__(self, original: BaseException, *, query_stage: str, query_identifier: str):
        self.original = original
        self.query_stage = query_stage
        self.query_identifier = query_identifier
        super().__init__(f"{type(original).__name__} in {query_identifier}")

    def diagnostics(self) -> dict[str, Any]:
        """Return metadata only; never include SQL text or connection values."""
        original = self.original
        diag = getattr(original, "diag", None)
        sqlstate = getattr(original, "sqlstate", None) or getattr(diag, "sqlstate", None)
        column = getattr(diag, "column_name", None)
        table = getattr(diag, "table_name", None)
        payload: dict[str, Any] = {
            "runtime_error_category": type(original).__name__,
            "query_stage": self.query_stage,
            "query_identifier": self.query_identifier,
        }
        if sqlstate:
            payload["sqlstate"] = str(sqlstate)
        if column:
            payload["undefined_column"] = str(column)
        if table:
            payload["table"] = str(table)
        return payload


EXTRACTION_SQL = """
SELECT c.id AS command_id,
       c.controllable_device_id AS device_id,
       d.controller_node_id,
       d.property_id,
       d.room_id,
       d.device_type,
       c.capability_code,
       c.parameters,
       c.requested_at,
       c.status,
       c.requested_by_user_id,
       c.scene_execution_id,
       c.origin_schedule_run_id,
       c.origin_rule_execution_id,
       c.data_environment,
       c.physical_source,
       p.timezone,
       cap.allowed_values_json,
       cap.min_value,
       cap.max_value,
       r.housing_id AS room_property_id
FROM device_commands c
JOIN controllable_devices d ON d.id = c.controllable_device_id
JOIN housings p ON p.id = d.property_id
LEFT JOIN rooms r ON r.id = d.room_id
LEFT JOIN device_capabilities cap
       ON cap.controllable_device_id = d.id
      AND cap.capability_code = c.capability_code
WHERE (%s::timestamptz IS NULL OR c.requested_at >= %s::timestamptz)
  AND (%s::timestamptz IS NULL OR c.requested_at < %s::timestamptz)
"""

# The R1 telemetry migration is intentionally additive.  A running
# operational database may therefore be one schema revision behind the ML
# project (for example, before V29).  Keep the source inventory explicit and
# let the extractor degrade to a privacy-safe legacy report instead of
# failing on a missing table/column.  No legacy value is guessed.
_PROFILE_SOURCES: tuple[tuple[str, str | None], ...] = (
    ("housings", None),
    ("rooms", None),
    ("controller_nodes", None),
    ("controllable_devices", None),
    ("device_commands", "requested_at"),
    ("scene_executions", "started_at"),
    ("scene_execution_actions", "started_at"),
    ("schedule_runs", "started_at"),
    ("rule_executions", "started_at"),
    ("device_state_history", "observed_at"),
    ("sensor_telemetry_history", "observed_at"),
)

COMMAND_DISTRIBUTION_SQL = """
SELECT CASE
         WHEN scene_execution_id IS NULL AND requested_by_user_id IS NOT NULL THEN 'DIRECT_MANUAL_OWNER'
         WHEN scene_execution_id IS NOT NULL THEN 'SCENE_OR_AUTOMATED'
         ELSE 'UNKNOWN'
       END AS provenance_class,
       status, c.data_environment, c.physical_source, COUNT(*) AS row_count
FROM device_commands c
GROUP BY 1, 2, 3, 4
ORDER BY 1, 2, 3, 4
"""


def _schema_inventory(cursor) -> dict[str, set[str]]:
    """Return the public-schema table/column inventory using SELECT only."""
    cursor.execute(
        """
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = current_schema()
        ORDER BY table_name, ordinal_position
        """
    )
    inventory: dict[str, set[str]] = {}
    for table_name, column_name in cursor.fetchall():
        inventory.setdefault(str(table_name), set()).add(str(column_name))
    return inventory


def _flyway_version(cursor, inventory: dict[str, set[str]]) -> str:
    """Read the latest migration marker without assuming Flyway exists."""
    if "flyway_schema_history" not in inventory:
        return "NOT_OBSERVED"
    cursor.execute(
        "SELECT version FROM flyway_schema_history "
        "WHERE success = true ORDER BY installed_rank DESC LIMIT 1"
    )
    row = cursor.fetchone()
    return str(row[0]) if row and row[0] is not None else "NOT_OBSERVED"


def _profile_sources(cursor, inventory: dict[str, set[str]]) -> list[dict[str, Any]]:
    """Profile known sources, reporting missing R1 sources rather than crashing."""
    profile: list[dict[str, Any]] = []
    for source, timestamp_column in _PROFILE_SOURCES:
        columns = inventory.get(source)
        if columns is None:
            profile.append({
                "source": source,
                "available": False,
                "row_count": None,
                "earliest": None,
                "latest": None,
                "reason": "TABLE_NOT_PRESENT",
            })
            continue
        if timestamp_column and timestamp_column in columns:
            query = f"SELECT COUNT(*), MIN({timestamp_column}), MAX({timestamp_column}) FROM {source}"
            cursor.execute(query)
            count, earliest, latest = cursor.fetchone()
        else:
            cursor.execute(f"SELECT COUNT(*) FROM {source}")
            count = cursor.fetchone()[0]
            earliest = latest = None
        profile.append({
            "source": source,
            "available": True,
            "row_count": int(count),
            "earliest": earliest.isoformat() if earliest else None,
            "latest": latest.isoformat() if latest else None,
            "reason": None if not timestamp_column or timestamp_column in columns else "TIMESTAMP_COLUMN_NOT_PRESENT",
        })
    return profile


def _select_expression(alias: str, column: str, columns: set[str], fallback: str) -> str:
    return f"{alias}.{column}" if column in columns else fallback


def _legacy_capability_report(inventory: dict[str, set[str]]) -> dict[str, Any]:
    command_columns = inventory.get("device_commands", set())
    housing_columns = inventory.get("housings", set())
    controller_columns = inventory.get("controller_nodes", set())
    return {
        "r1_telemetry_migration_present": "device_state_history" in inventory,
        "device_commands_environment": "data_environment" in command_columns,
        "device_commands_physical_source": "physical_source" in command_columns,
        "housings_timezone": "timezone" in housing_columns,
        "controller_nodes_physical_source": "physical_source" in controller_columns,
        "missing_r1_tables": [source for source, _ in _PROFILE_SOURCES if source not in inventory],
        "legacy_unclassified_reality": (
            "data_environment" not in command_columns
            or "physical_source" not in command_columns
            or "timezone" not in housing_columns
        ),
    }


def _legacy_dimension_counts(cursor, inventory: dict[str, set[str]], total_commands: int) -> dict[str, int]:
    """Count unknown dimensions without assigning legacy rows a value."""
    command_columns = inventory.get("device_commands", set())
    housing_columns = inventory.get("housings", set())
    if "data_environment" in command_columns:
        cursor.execute(
            "SELECT COUNT(*) FROM device_commands "
            "WHERE data_environment IS NULL OR data_environment = 'UNKNOWN'"
        )
        unknown_environment = int(cursor.fetchone()[0])
    else:
        unknown_environment = total_commands
    if "physical_source" in command_columns:
        cursor.execute(
            "SELECT COUNT(*) FROM device_commands "
            "WHERE physical_source IS NULL OR physical_source = 'UNKNOWN'"
        )
        unknown_source = int(cursor.fetchone()[0])
    else:
        unknown_source = total_commands
    if "timezone" in housing_columns:
        cursor.execute(
            """
            SELECT COUNT(*)
            FROM device_commands c
            JOIN controllable_devices d ON d.id = c.controllable_device_id
            JOIN housings p ON p.id = d.property_id
            WHERE p.timezone IS NULL OR btrim(p.timezone) = ''
            """
        )
        unknown_timezone = int(cursor.fetchone()[0])
    else:
        unknown_timezone = total_commands
    return {
        "UNKNOWN_ENVIRONMENT": unknown_environment,
        "UNKNOWN_PHYSICAL_SOURCE": unknown_source,
        "UNKNOWN_TIMEZONE": unknown_timezone,
    }


@dataclass(frozen=True)
class ExtractionResult:
    events: list[ScheduleOpportunityEvent]
    report: dict[str, Any]


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("requested_at must be timezone-aware")
    return value.astimezone(timezone.utc)


def _connect(config: PipelineConfig):
    try:
        import psycopg
    except ImportError as error:  # pragma: no cover - dependency installation issue
        raise RuntimeError("psycopg is required for PostgreSQL extraction") from error
    connection_options = config.datasource_connection()
    if "connection_string" in connection_options:
        # Backwards-compatible URL fallback.  The preferred path below uses
        # keyword parameters so a password never needs URL concatenation or
        # escaping.
        connection = psycopg.connect(connection_options["connection_string"])
    else:
        connection = psycopg.connect(**connection_options)
    connection.execute("SET default_transaction_read_only = on")
    connection.execute("SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY")
    connection.execute("SELECT set_config('statement_timeout', %s, false)",
                       (f"{config.statement_timeout_ms}ms",))
    # End the setup transaction so every extraction SELECT starts with the
    # read-only session characteristics in force.
    connection.commit()
    return connection


def extract_schedule_events(config: PipelineConfig) -> ExtractionResult:
    """Extract eligible rows with a read-only transaction and no operational writes."""
    counters: dict[str, int] = {
        "input_candidates": 0,
        "eligible_rows": 0,
        "excluded_rows": 0,
    }
    exclusion_counts: dict[str, int] = {}
    events: list[ScheduleOpportunityEvent] = []
    if config.validation_mode == "PRODUCTION" and (config.legacy_manifest is not None or config.owner_behavior_manifest is not None):
        raise ValueError("production extraction cannot consume offline review manifests")
    if config.validation_mode != "CONTROLLED_VALIDATION_LEGACY" and config.legacy_manifest is not None:
        raise ValueError("legacy manifests require CONTROLLED_VALIDATION_LEGACY mode")
    if config.validation_mode != "OWNER_BEHAVIOR_VALIDATION" and config.owner_behavior_manifest is not None:
        raise ValueError("owner behavior manifests require OWNER_BEHAVIOR_VALIDATION mode")
    if config.validation_mode == "OWNER_BEHAVIOR_VALIDATION" and config.owner_behavior_manifest is None:
        raise ValueError("OWNER_BEHAVIOR_VALIDATION requires an explicit review manifest")
    legacy_manifest: LegacyValidationManifest | None = None
    if config.legacy_manifest is not None:
        legacy_manifest = load_legacy_manifest(config.legacy_manifest)
    owner_behavior_manifest: OwnerBehaviorValidationManifest | None = None
    if config.owner_behavior_manifest is not None:
        owner_behavior_manifest = load_owner_behavior_manifest(config.owner_behavior_manifest)
    key = config.pseudonym_key.get_secret_value() if config.pseudonym_key else None
    start = config.observation_start
    end = config.observation_end
    with _connect(config) as connection:
        with connection.cursor() as cursor:
            inventory = _schema_inventory(cursor)
            flyway_version = _flyway_version(cursor, inventory)
            cursor.execute("SELECT current_database(), current_schema()")
            database_name, schema_name = cursor.fetchone()
            cursor.execute("SHOW default_transaction_read_only")
            read_only_setting = str(cursor.fetchone()[0]).lower() == "on"
            cursor.execute("SHOW transaction_read_only")
            transaction_read_only = str(cursor.fetchone()[0]).lower() == "on"
            source_profile = _profile_sources(cursor, inventory)
            command_columns = inventory.get("device_commands", set())
            environment_expression = _select_expression("c", "data_environment", command_columns, "'UNKNOWN'")
            physical_source_expression = _select_expression("c", "physical_source", command_columns, "'UNKNOWN'")
            cursor.execute(COMMAND_DISTRIBUTION_SQL.replace(
                "c.data_environment", environment_expression
            ).replace("c.physical_source", physical_source_expression))
            command_distribution = [
                {"provenance_class": row[0], "status": row[1],
                 "data_environment": row[2], "physical_source": row[3],
                 "row_count": row[4]}
                for row in cursor.fetchall()
            ]
            scene_origin_distribution: list[dict[str, Any]] = []
            if {"scene_execution_id"}.issubset(command_columns) and {
                "id", "origin_type"
            }.issubset(inventory.get("scene_executions", set())):
                cursor.execute(
                    """
                    SELECT COALESCE(se.origin_type, 'UNKNOWN') AS origin_type,
                           COUNT(*)
                    FROM device_commands c
                    JOIN scene_executions se ON se.id = c.scene_execution_id
                    GROUP BY 1 ORDER BY 1
                    """
                )
                scene_origin_distribution = [
                    {"origin_type": str(row[0]), "row_count": int(row[1])}
                    for row in cursor.fetchall()
                ]
            housing_columns = inventory.get("housings", set())
            timezone_expression = _select_expression("p", "timezone", housing_columns, "NULL")
            extraction_sql = EXTRACTION_SQL.replace("c.data_environment", environment_expression)
            extraction_sql = extraction_sql.replace("c.physical_source", physical_source_expression)
            extraction_sql = extraction_sql.replace("p.timezone", timezone_expression)
            cursor.execute(extraction_sql, (start, start, end, end))
            for row in cursor.fetchall():
                counters["input_candidates"] += 1
                mapped = _eligible_row(row, key, exclusion_counts, config.validation_mode,
                                       legacy_manifest, owner_behavior_manifest)
                if mapped is None:
                    counters["excluded_rows"] += 1
                else:
                    events.append(mapped)
                    counters["eligible_rows"] += 1

            profile_counts = {
                item["source"]: item["row_count"]
                for item in source_profile
                if item["row_count"] is not None
            }
            total_commands = int(profile_counts.get("device_commands", 0))
            legacy_dimensions = _legacy_dimension_counts(cursor, inventory, total_commands)
            runtime_counts = dict(profile_counts)
            provenance_counts = {
                "direct_manual_lineage_candidate": sum(
                    int(item["row_count"])
                    for item in command_distribution
                    if item["provenance_class"] == "DIRECT_MANUAL_OWNER"
                ),
                "scene_or_automated_lineage": sum(
                    int(item["row_count"])
                    for item in command_distribution
                    if item["provenance_class"] == "SCENE_OR_AUTOMATED"
                ),
                "unknown_lineage": sum(
                    int(item["row_count"])
                    for item in command_distribution
                    if item["provenance_class"] == "UNKNOWN"
                ),
                "successful_direct_manual_lineage_candidate": sum(
                    int(item["row_count"])
                    for item in command_distribution
                    if item["provenance_class"] == "DIRECT_MANUAL_OWNER"
                    and str(item["status"]).upper() == "SUCCESS"
                ),
                "failed_or_non_success": sum(
                    int(item["row_count"])
                    for item in command_distribution
                    if str(item["status"]).upper() != "SUCCESS"
                ),
            }
            if "device_commands" in inventory:
                cursor.execute(
                    """
                    SELECT COUNT(DISTINCT d.property_id),
                           COUNT(DISTINCT c.controllable_device_id),
                           COUNT(DISTINCT c.requested_at::date)
                    FROM device_commands c
                    JOIN controllable_devices d ON d.id = c.controllable_device_id
                    """
                )
                property_count, device_count, utc_active_days = cursor.fetchone()
            else:  # pragma: no cover - defensive schema compatibility
                property_count = device_count = utc_active_days = 0
            runtime_counts.update({
                "properties_with_commands": int(property_count or 0),
                "devices_with_commands": int(device_count or 0),
                "distinct_active_days_utc": int(utc_active_days or 0),
                **provenance_counts,
            })

    events.sort(key=lambda item: (
        item.local_datetime, item.property_id_pseudo, item.device_id_pseudo,
        item.capability, item.normalized_action, item.dataset_event_id,
    ))
    report = {
        **counters,
        "exclusion_counts": dict(sorted(exclusion_counts.items())),
        "property_count": len({item.property_id_pseudo for item in events}),
        "device_count": len({item.device_id_pseudo for item in events}),
        "earliest_event": events[0].requested_at_utc.isoformat() if events else None,
        "latest_event": events[-1].requested_at_utc.isoformat() if events else None,
        "source_profile": source_profile,
        "runtime_counts": runtime_counts,
        "legacy_unclassified_dimensions": legacy_dimensions,
        "command_distribution": command_distribution,
        "scene_origin_distribution": scene_origin_distribution,
        "database": {"name": str(database_name), "schema": str(schema_name)},
        "schema_capabilities": _legacy_capability_report(inventory),
        "flyway_version": flyway_version,
        "read_only_connection": read_only_setting and transaction_read_only,
        "transaction_read_only": transaction_read_only,
        "source_schema_version": config.source_schema_version or flyway_version,
        "validation_mode": config.validation_mode,
        "environment_filter": ["PRODUCTION"] if config.validation_mode == "PRODUCTION" else ["DEVELOPMENT"],
        "physical_source_filter": (
            ["REAL_CONTROLLER", "SIMULATOR"]
            if config.validation_mode == "OWNER_BEHAVIOR_VALIDATION" else ["REAL_CONTROLLER"]
        ),
        "source_label": config.source_label,
        "legacy_manifest": {
            "used": legacy_manifest is not None,
            "approved_entries": len(legacy_manifest.approved_entries()) if legacy_manifest else 0,
            "content_sha256": legacy_manifest.content_sha256 if legacy_manifest else None,
        },
        "owner_behavior_manifest": {
            "used": owner_behavior_manifest is not None,
            "review_status": owner_behavior_manifest.review_status if owner_behavior_manifest else None,
            "approved_entries": len(owner_behavior_manifest.approved_entries()) if owner_behavior_manifest else 0,
            "content_sha256": owner_behavior_manifest.content_sha256 if owner_behavior_manifest else None,
        },
        "dataset_policy": (
            "NON_PRODUCTION_OWNER_ATTESTED_SIMULATOR_TARGETED_DEVELOPMENT_HISTORICAL_BEHAVIOR_OFFLINE_RESEARCH_ONLY"
            if config.validation_mode == "OWNER_BEHAVIOR_VALIDATION" else None
        ),
        "status": "OK" if events else "INSUFFICIENT_DATA",
    }
    return ExtractionResult(events, report)


def _eligible_row(row: Any, key: str | None, exclusions: dict[str, int],
                  validation_mode: str = "PRODUCTION",
                  legacy_manifest: LegacyValidationManifest | None = None,
                  owner_behavior_manifest: OwnerBehaviorValidationManifest | None = None) -> ScheduleOpportunityEvent | None:
    def exclude(reason: str) -> None:
        exclusions[reason] = exclusions.get(reason, 0) + 1

    # psycopg rows are tuples in the documented SELECT order.
    if len(row) >= 21:
        (command_id, device_id, controller_node_id, property_id, room_id, device_type, capability,
         parameters, requested_at, status, requested_by_user_id, scene_execution_id,
         origin_schedule_run_id, origin_rule_execution_id, environment, physical_source,
         property_timezone, allowed_values_json, min_value, max_value, room_property_id) = row[:21]
    elif len(row) == 19:
        (command_id, device_id, controller_node_id, property_id, room_id, device_type, capability,
         parameters, requested_at, status, requested_by_user_id, scene_execution_id,
         environment, physical_source, property_timezone, allowed_values_json,
         min_value, max_value, room_property_id) = row
        origin_schedule_run_id = None
        origin_rule_execution_id = None
    else:  # compatibility for focused callers using the pre-controller tuple
        controller_node_id = None
        (command_id, device_id, property_id, room_id, device_type, capability,
         parameters, requested_at, status, requested_by_user_id, scene_execution_id,
         environment, physical_source, property_timezone, allowed_values_json,
         min_value, max_value, room_property_id) = row
        origin_schedule_run_id = None
        origin_rule_execution_id = None
    if scene_execution_id is not None:
        exclude("AUTOMATED_SCENE_LINEAGE")
        return None
    if origin_schedule_run_id is not None:
        exclude("AUTOMATED_SCHEDULE_LINEAGE")
        return None
    if origin_rule_execution_id is not None:
        exclude("AUTOMATED_RULE_LINEAGE")
        return None
    if requested_by_user_id is None:
        exclude("UNKNOWN_PROVENANCE")
        return None
    if room_id is not None and room_property_id != property_id:
        exclude("INVALID_SCOPE")
        return None
    if status != "SUCCESS":
        exclude("FAILED_OR_NON_SUCCESS")
        return None
    if not requested_at:
        exclude("UNKNOWN_TIMESTAMP")
        return None
    effective_environment = str(environment).upper() if environment is not None else "UNKNOWN"
    effective_source = str(physical_source).upper() if physical_source is not None else "UNKNOWN"
    if validation_mode == "CONTROLLED_VALIDATION_LEGACY" and legacy_manifest is not None:
        if effective_environment == "UNKNOWN" and effective_source == "UNKNOWN":
            entry = legacy_manifest.matching_entry(property_id, device_id, controller_node_id, requested_at)
            if entry is not None:
                effective_environment = entry.approved_data_environment
                effective_source = entry.approved_physical_source
            else:
                exclude("LEGACY_SCOPE_NOT_APPROVED")
                return None
    if validation_mode == "OWNER_BEHAVIOR_VALIDATION":
        if owner_behavior_manifest is None:
            exclude("OWNER_BEHAVIOR_REVIEW_REQUIRED")
            return None
        entry = owner_behavior_manifest.matching_entry(
            property_id, device_id, controller_node_id, str(capability), requested_at,
            int(command_id) if command_id is not None else None)
        if entry is None:
            exclude("OWNER_BEHAVIOR_NOT_APPROVED")
            return None
        # Historical V28 rows are unknown.  The manifest supplies only the
        # reviewed offline classification; it never changes PostgreSQL.
        if effective_environment == "UNKNOWN":
            effective_environment = entry.approved_data_environment
        if effective_source == "UNKNOWN":
            effective_source = entry.approved_physical_source
    if effective_environment == "UNKNOWN":
        exclude("UNKNOWN_ENVIRONMENT")
        return None
    expected_environment = "PRODUCTION" if validation_mode == "PRODUCTION" else "DEVELOPMENT"
    if effective_environment != expected_environment:
        exclude("NON_PRODUCTION")
        return None
    if effective_source == "UNKNOWN":
        exclude("UNKNOWN_PHYSICAL_SOURCE")
        return None
    if effective_source == "SIMULATOR" and validation_mode != "OWNER_BEHAVIOR_VALIDATION":
        exclude("SIMULATOR")
        return None
    if effective_source not in {"REAL_CONTROLLER", "SIMULATOR"}:
        exclude("UNKNOWN_PHYSICAL_SOURCE")
        return None
    if not property_timezone:
        exclude("UNKNOWN_TIMEZONE")
        return None
    try:
        requested_utc = _as_utc(requested_at)
        local_features = local_time_features(requested_utc, property_timezone)
    except (TypeError, ValueError, KeyError):
        exclude("UNKNOWN_TIMEZONE")
        return None
    normalized = normalize_action(capability, parameters, {
        "allowed_values_json": allowed_values_json,
        "min_value": min_value,
        "max_value": max_value,
    })
    if normalized[0] is None:
        exclude(normalized[1])
        return None
    action, value = normalized
    try:
        return ScheduleOpportunityEvent(
            dataset_event_id=pseudonym("event", command_id, key),
            property_id_pseudo=pseudonym("property", property_id, key),
            room_id_pseudo=pseudonym("room", room_id, key) if room_id is not None else None,
            device_id_pseudo=pseudonym("device", device_id, key),
            device_type=str(device_type),
            capability=str(capability).upper(),
            normalized_action=action,
            normalized_value=value,
            requested_at_utc=requested_utc,
            property_timezone=property_timezone,
            **local_features,
            outcome="SUCCESS",
            origin="DIRECT_MANUAL_OWNER",
            data_environment=effective_environment,
            physical_source=effective_source,
        )
    except (TypeError, ValueError):
        exclude("INVALID_SCHEMA")
        return None
