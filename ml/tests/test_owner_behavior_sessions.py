from datetime import datetime, timedelta, timezone

import pytest

from casahost_ml.config import PipelineConfig
from casahost_ml.extraction.owner_behavior_sessions import (
    _build_session,
    _parse_commands,
    _split_group,
    build_session_rows_sql,
    derive_session_gap_rule,
    MISSING_PROVENANCE_SCHEMA,
    review_session_report,
    SessionSegmentationResult,
    segment_owner_behavior_sessions,
)
from casahost_ml.extraction.postgres import ReadOnlyQueryError


def _row(when: datetime, **overrides):
    values = {
        "command_id": 1,
        "device_id": 10,
        "controller_node_id": 5,
        "property_id": 20,
        "room_id": 30,
        "device_type": "LIGHT",
        "device_name": "Bedroom Light",
        "capability": "TURN_ON",
        "parameters": "{}",
        "requested_at": when,
        "status": "SUCCESS",
        "requested_by_user_id": 99,
        "scene_execution_id": None,
        "request_id": "owner-request",
        "data_environment": "DEVELOPMENT",
        "physical_source": "UNKNOWN",
        "property_timezone": "Africa/Casablanca",
        "allowed_values_json": None,
        "min_value": None,
        "max_value": None,
        "controller_type": "RASPBERRY_PI",
        "controller_physical_source": "SIMULATOR",
    }
    values.update(overrides)
    return tuple(values[key] for key in (
        "command_id", "device_id", "controller_node_id", "property_id", "room_id",
        "device_type", "device_name", "capability", "parameters", "requested_at",
        "status", "requested_by_user_id", "scene_execution_id", "request_id",
        "data_environment", "physical_source", "property_timezone", "allowed_values_json",
        "min_value", "max_value", "controller_type", "controller_physical_source",
    ))


def test_gap_rule_is_derived_from_observed_same_day_intervals():
    base = datetime(2026, 9, 1, 18, 0, tzinfo=timezone.utc)
    rows = [_row(base + timedelta(seconds=seconds), command_id=index)
            for index, seconds in enumerate((0, 10, 30, 90), start=1)]
    commands, _, _ = _parse_commands(rows)
    rule = derive_session_gap_rule(commands)
    assert rule.method == "THREE_TIMES_MEDIAN_SAME_LOCAL_DATE_GAP"
    assert rule.sample_count == 3
    assert rule.threshold_seconds >= 120


def test_sessions_split_on_local_date_and_temporal_gap_without_leaking_ids():
    base = datetime(2026, 9, 1, 18, 0, tzinfo=timezone.utc)
    rows = [
        _row(base, command_id=1),
        _row(base + timedelta(seconds=20), command_id=2),
        _row(base + timedelta(minutes=20), command_id=3),
        _row(base + timedelta(days=1), command_id=4),
    ]
    commands, exclusions, direct = _parse_commands(rows)
    rule = derive_session_gap_rule(commands)
    # The observed median is small, so the long gap starts a new session.
    assert rule.threshold_seconds < 1200
    assert len(commands) == 4
    assert not exclusions
    assert direct == 4

    segments = _split_group(commands, rule.threshold_seconds)
    assert len(segments) == 3
    first = _build_session(segments[0], "A", "rev_parent", 1)
    assert first.owner_decision == "REQUIRED"
    assert first.local_date.isoformat() == "2026-09-01"
    assert first.successful_direct_manual_command_count == 2
    public = first.public_dict()
    assert "property_id" not in public
    assert "from_utc" not in public
    assert "request_id" not in str(public)


def test_non_manual_or_invalid_rows_are_excluded_and_test_signal_is_review_only():
    base = datetime(2026, 9, 1, 18, 0, tzinfo=timezone.utc)
    rows = [
        _row(base, command_id=1, scene_execution_id=8),
        _row(base, command_id=2, status="FAILED"),
        _row(base, command_id=3, capability="NOT_SUPPORTED"),
        _row(base, command_id=4, request_id="script-load-test-4"),
    ]
    commands, exclusions, direct = _parse_commands(rows)
    assert direct == 3  # scene child is removed before direct-manual counting
    assert len(commands) == 1
    assert exclusions["AUTOMATED_SCENE_LINEAGE"] == 1
    assert exclusions["FAILED_OR_NON_SUCCESS"] == 1
    assert exclusions["UNSUPPORTED_ACTION"] == 1
    assert commands[0].request_id_pattern is True


def test_schedule_and_rule_lineage_are_excluded_from_incremental_owner_evidence():
    base = datetime(2026, 9, 1, 18, 0, tzinfo=timezone.utc)
    schedule_row = list(_row(base, command_id=10))
    rule_row = list(_row(base + timedelta(seconds=1), command_id=11))
    # V29 query order inserts origin_schedule_run_id and
    # origin_rule_execution_id immediately after scene_execution_id.
    schedule_row[13:13] = [101, None]
    rule_row[13:13] = [None, 202]
    commands, exclusions, direct = _parse_commands([tuple(schedule_row), tuple(rule_row)])
    assert commands == []
    assert direct == 0
    assert exclusions["AUTOMATED_SCHEDULE_LINEAGE"] == 1
    assert exclusions["AUTOMATED_RULE_LINEAGE"] == 1


def test_session_query_uses_frozen_scene_lineage_not_device_command_origin_columns():
    inventory = {
        "device_commands": {
            "id", "controllable_device_id", "requested_by_user_id", "scene_execution_id",
            "request_id", "data_environment", "physical_source",
        },
        "controllable_devices": {"id"},
        "housings": {"id", "timezone"},
        "device_capabilities": {"controllable_device_id", "capability_code", "allowed_values_json", "min_value", "max_value"},
        "controller_nodes": {"id", "controller_type", "physical_source"},
        "scene_executions": {"id", "origin_schedule_run_id", "origin_rule_execution_id"},
    }
    sql = build_session_rows_sql(inventory)
    assert "se.origin_schedule_run_id" in sql
    assert "se.origin_rule_execution_id" in sql
    assert "c.origin_schedule_run_id" not in sql
    assert "c.origin_rule_execution_id" not in sql


def test_pre_v29_query_projects_unknown_additive_fields_and_fails_closed_without_scene_lineage():
    inventory = {
        "device_commands": {"id", "controllable_device_id", "requested_by_user_id", "request_id"},
        "controllable_devices": {"id"},
        "housings": {"id"},
        "controller_nodes": {"id", "controller_type"},
    }
    sql = build_session_rows_sql(inventory)
    assert "'UNKNOWN'" in sql
    assert MISSING_PROVENANCE_SCHEMA in sql
    row = list(_row(datetime(2026, 9, 1, 18, 0, tzinfo=timezone.utc)))
    # Compatibility projection keeps the 24-column contract and marks the
    # missing lineage schema explicitly rather than guessing manual behavior.
    row[13:13] = [MISSING_PROVENANCE_SCHEMA, None]
    commands, exclusions, direct = _parse_commands([row])
    assert commands == []
    assert direct == 0
    assert exclusions["UNKNOWN_PROVENANCE_SCHEMA"] == 1


def test_read_only_query_error_reports_safe_undefined_column_diagnostics():
    class Diagnostic:
        sqlstate = "42703"
        column_name = "origin_schedule_run_id"
        table_name = "device_commands"

    class UndefinedColumn(Exception):
        sqlstate = "42703"
        diag = Diagnostic()

    error = ReadOnlyQueryError(
        UndefinedColumn("credentials must never be exposed"),
        query_stage="incremental_owner_behavior_extraction",
        query_identifier="owner_behavior.incremental_session_rows",
    )
    payload = error.diagnostics()
    assert payload == {
        "runtime_error_category": "UndefinedColumn",
        "query_stage": "incremental_owner_behavior_extraction",
        "query_identifier": "owner_behavior.incremental_session_rows",
        "sqlstate": "42703",
        "undefined_column": "origin_schedule_run_id",
        "table": "device_commands",
    }
    assert "credentials" not in str(payload)


def test_action_value_distribution_and_alternating_signal_are_safe():
    base = datetime(2026, 9, 1, 18, 0, tzinfo=timezone.utc)
    rows = [
        _row(base, command_id=1, capability="TURN_ON"),
        _row(base + timedelta(seconds=1), command_id=2, capability="TURN_OFF"),
        _row(base + timedelta(seconds=2), command_id=3, capability="TURN_ON"),
    ]
    commands, _, _ = _parse_commands(rows)
    assert [command.action_token for command in commands] == ["ON", "OFF", "ON"]
    assert len({command.action_token for command in commands}) == 2


def test_review_report_requires_decisions_and_exposes_coverage_not_ids():
    base = datetime(2026, 9, 1, 18, 0, tzinfo=timezone.utc)
    commands, _, _ = _parse_commands([_row(base, command_id=1)])
    rule = derive_session_gap_rule(commands)
    session = _build_session(commands, "A", "rev_parent", 1)
    payload = review_session_report(SessionSegmentationResult(
        sessions=[session], report={"successful_normalized_direct_manual_rows": 1}
    ))
    assert payload["parent_group_status"] == {"A": "PARTIAL", "B": "PARTIAL", "C": "PARTIAL", "D": "PARTIAL"}
    assert payload["next_action"] == "OWNER_DECISION_REQUIRED_FOR_EVERY_SELECTED_SUBGROUP"
    assert payload["unsure_is_approved"] is False
    assert "property_id" not in str(payload["subgroups"])


def test_live_review_path_reaches_query_layer_with_separate_datasource(monkeypatch: pytest.MonkeyPatch):
    """Regression for the undefined pseudonymization key in live grouping."""
    for name, value in {
        "CASAHOST_ML_DB_HOST": "db.example.test",
        "CASAHOST_ML_DB_PORT": "5432",
        "CASAHOST_ML_DB_NAME": "postgres",
        "CASAHOST_ML_DB_USER": "readonly",
        "CASAHOST_ML_DB_PASSWORD": "test-only-password",
        "CASAHOST_ML_DB_SSLMODE": "require",
    }.items():
        monkeypatch.setenv(name, value)
    monkeypatch.delenv("CASAHOST_ML_DATABASE_URL", raising=False)
    config = PipelineConfig.from_environment()
    row = _row(
        datetime(2026, 9, 3, 18, 0, tzinfo=timezone.utc),
        data_environment="DEVELOPMENT",
        physical_source="REAL_CONTROLLER",
        controller_physical_source="REAL_CONTROLLER",
    )

    class FakeCursor:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def execute(self, *_args, **_kwargs):
            return None

        def fetchall(self):
            return [row]

    class FakeConnection:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def cursor(self):
            return FakeCursor()

    def fake_connect(received_config):
        assert received_config.datasource_source() == "separate"
        assert received_config.datasource_connection()["password"] == "test-only-password"
        return FakeConnection()

    monkeypatch.setattr(
        "casahost_ml.extraction.owner_behavior_sessions._connect", fake_connect
    )

    result = segment_owner_behavior_sessions(config, parent_group_limit=4)

    assert len(result.sessions) == 1
    assert result.sessions[0].subgroup_id == "A-01"
    assert result.report["raw_rows"] == 1
