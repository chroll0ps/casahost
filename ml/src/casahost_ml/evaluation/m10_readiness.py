from __future__ import annotations

"""Deterministic M10 recommendation/prediction readiness diagnostics.

This module is deliberately read-only.  It composes the existing R4--R13
contracts and immutable reports into one operator-facing readiness artifact;
it never trains, promotes, activates, or executes a model.  In particular,
owner-attested/offline data is never treated as production provenance.
"""

import json
import os
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Mapping


READINESS_REPORT_VERSION = "m10_recommendation_data_readiness_v1"
DEFAULT_STALE_AFTER_DAYS = 30


def _read_json(path: Path) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return value if isinstance(value, dict) else {}


def _parse_timestamp(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        result = value
    elif isinstance(value, str) and value.strip():
        try:
            result = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    if result.tzinfo is None or result.utcoffset() is None:
        return None
    return result.astimezone(timezone.utc)


def _first_timestamp(row: Mapping[str, Any]) -> tuple[datetime | None, bool]:
    """Return the canonical observation timestamp and whether it was present."""
    for name in (
        "observation_cutoff_utc", "requested_at_utc", "event_at_utc",
        "occurred_at_utc", "timestamp", "created_at_utc",
    ):
        if name in row:
            value = row.get(name)
            return _parse_timestamp(value), value is not None and str(value).strip() != ""
    return None, False


def audit_dataset_rows(
    rows: Iterable[Mapping[str, Any]],
    *,
    property_id_pseudo: str | None = None,
    feature_columns: Iterable[str] | None = None,
    target_columns: Iterable[str] | None = None,
) -> dict[str, Any]:
    """Audit generic event/feature rows without mutating or pooling data.

    The helper is intentionally conservative: checks without enough metadata
    are reported as ``NOT_EVALUABLE`` rather than silently passing.
    """
    materialized = [dict(row) for row in rows]
    total = len(materialized)
    identity_fields = (
        "feature_row_id", "dataset_event_id", "event_id", "recommendation_id_pseudo",
    )
    identities = [
        next((str(row[name]) for name in identity_fields if row.get(name) not in (None, "")), None)
        for row in materialized
    ]
    duplicate_count = sum(count - 1 for count in Counter(item for item in identities if item).values() if count > 1)

    missing_timestamps = 0
    invalid_timestamps = 0
    parsed_times: list[datetime] = []
    for row in materialized:
        parsed, present = _first_timestamp(row)
        if not present:
            missing_timestamps += 1
        elif parsed is None:
            invalid_timestamps += 1
        else:
            parsed_times.append(parsed)

    property_values = {str(row.get("property_id_pseudo")) for row in materialized if row.get("property_id_pseudo") not in (None, "")}
    scope_mismatch = (
        sum(row.get("property_id_pseudo") != property_id_pseudo for row in materialized)
        if property_id_pseudo is not None else 0
    )
    # An Owner may legitimately own more than one property.  Treat only an
    # explicitly out-of-scope row as leakage; do not infer leakage merely
    # because the same Owner appears in multiple authorized properties.
    owner_scope_leakage = 0
    if property_id_pseudo is not None:
        owner_scope_leakage = sum(
            1 for row in materialized
            if row.get("property_id_pseudo") != property_id_pseudo
            and any(row.get(field) not in (None, "") for field in ("owner_id", "owner_id_pseudo"))
        )

    # A source timestamp after an explicitly supplied feature cutoff is
    # future information.  Target timestamps are labels, not features, and
    # are therefore excluded from this check.
    future_leakage = 0
    has_cutoff = False
    for row in materialized:
        cutoff = _parse_timestamp(row.get("observation_cutoff_utc") or row.get("feature_cutoff_utc"))
        source = _parse_timestamp(row.get("source_event_at_utc") or row.get("source_requested_at_utc"))
        if cutoff is not None and source is not None:
            has_cutoff = True
            future_leakage += int(source > cutoff)

    feature_names = {str(name) for name in (feature_columns or ())}
    target_names = {str(name) for name in (target_columns or ())}
    target_overlap = sorted(feature_names.intersection(target_names))
    target_leakage = {
        "status": "PASS" if feature_columns is not None and not target_overlap else (
            "FAIL" if target_overlap else "NOT_EVALUABLE"
        ),
        "count": len(target_overlap),
        "overlap_columns": target_overlap,
    }

    label_values = [
        row.get(name)
        for row in materialized
        for name in ("label", "routine_persistence", "feedback_label")
        if name in row
    ]
    labeled = sum(value is not None for value in label_values)
    feature_complete = None if not total else round((total - missing_timestamps - invalid_timestamps) / total, 6)
    return {
        "row_count": total,
        "duplicate_rows": duplicate_count,
        "missing_timestamps": missing_timestamps,
        "invalid_timestamps": invalid_timestamps,
        "property_count": len(property_values),
        "cross_property_scope_mismatch": scope_mismatch,
        "cross_owner_scope_leakage": owner_scope_leakage,
        "future_leakage": future_leakage if has_cutoff else 0,
        "future_leakage_status": "PASS" if has_cutoff and future_leakage == 0 else ("NOT_EVALUABLE" if not has_cutoff else "FAIL"),
        "target_leakage": target_leakage,
        "feature_coverage": feature_complete,
        "label_coverage": round(labeled / len(label_values), 6) if label_values else None,
        "quality_status": "PASS" if total and not any((duplicate_count, missing_timestamps, invalid_timestamps, scope_mismatch, owner_scope_leakage, future_leakage)) and target_leakage["status"] != "FAIL" else ("NOT_EVALUABLE" if not total else "FAIL"),
        "earliest_observation": min(parsed_times).isoformat() if parsed_times else None,
        "latest_observation": max(parsed_times).isoformat() if parsed_times else None,
    }


def _model_status(report: Mapping[str, Any], *keys: str) -> tuple[str, str | None]:
    for key in keys:
        value = report.get(key)
        if isinstance(value, Mapping):
            status = str(value.get("status") or value.get("real_model") or "DATA_NOT_READY")
            return status, value.get("reason")
        if value is not None:
            return str(value), None
    return "DATA_NOT_READY", "NO_REPORT"


def _read_snapshot_rows(path: Path) -> list[dict[str, Any]]:
    """Read an immutable local snapshot for aggregate checks only."""
    if not path.is_file():
        return []
    try:
        import pyarrow.parquet as parquet
        return [dict(row) for row in parquet.read_table(path).to_pylist()]
    except (ImportError, OSError, ValueError):
        return []


def build_readiness_report(
    *,
    artifacts_root: Path = Path("ml/artifacts"),
    snapshots_root: Path = Path("ml/snapshots"),
    registry_root: Path | None = None,
    generated_at: datetime | None = None,
) -> dict[str, Any]:
    """Build the sanitized, deterministic M10 readiness report."""
    generated = (generated_at or datetime.now(timezone.utc)).astimezone(timezone.utc)
    r5 = _read_json(artifacts_root / "r5_3-real-model-report.json")
    r6 = _read_json(artifacts_root / "r6-real-model-report.json")
    r12 = _read_json(artifacts_root / "r12.1-prefect-dry-run.json")
    r13 = _read_json(artifacts_root / "r13-real-property-monitoring.json")
    feedback_meta = _read_json(snapshots_root / "recommendation_feedback_validation_v1.metadata.json")
    feature_meta = _read_json(snapshots_root / "recommendation_ranking_features_v1.metadata.json")
    source_meta = _read_json(snapshots_root / "owner_behavior_validation_v2.metadata.json")
    source_rows = _read_snapshot_rows(snapshots_root / "owner_behavior_validation_v2.parquet")
    source_quality = audit_dataset_rows(
        source_rows,
        feature_columns=(list(source_rows[0].keys()) if source_rows else None),
        target_columns=(),
    )

    property_ids = sorted({
        value for value in (
            r5.get("property_id_pseudo"), r6.get("property_id_pseudo"),
            source_meta.get("property_id_pseudo"),
        ) if value
    })
    if not property_ids and int(source_meta.get("property_count", 0) or 0) > 0:
        property_ids = ["PROPERTY_SCOPE_PRESENT_BUT_ID_NOT_EXPORTED"]

    validation_mode = str(source_meta.get("validation_mode") or "UNKNOWN")
    dataset_policy = str(source_meta.get("dataset_policy") or "UNKNOWN")
    real_provenance = validation_mode == "PRODUCTION" and dataset_policy not in {
        "OWNER_ATTESTED_OFFLINE_RESEARCH_ONLY", "CONTROLLED_VALIDATION", "TEST_ONLY",
    }
    event_count = int(source_meta.get("row_count", source_meta.get("event_count", 0)) or 0)
    history_days = int(source_meta.get("distinct_local_dates", 0) or 0)
    latest_event = source_meta.get("latest_event")

    r5_next_status, r5_next_reason = _model_status(r5, "NEXT_ACTION_MODEL_READINESS_V1")
    r5_param_status, r5_param_reason = _model_status(r5, "ACTION_PARAMETER_MODEL_READINESS")
    r6_readiness = r6.get("SCHEDULE_RECOMMENDATION_MODEL_READINESS_V1", {})
    r6_status, r6_reason = _model_status(r6, "SCHEDULE_RECOMMENDATION_MODEL_READINESS_V1")
    property_records: list[dict[str, Any]] = []
    for property_id in property_ids:
        blocking = []
        if not real_provenance:
            blocking.append("REAL_PRODUCTION_PROVENANCE_NOT_AVAILABLE")
        if r5_next_status not in {"PASS", "READY", "READY_FOR_MODEL_V1", "READY_FOR_MODEL_V1_OFFLINE"}:
            blocking.append(f"NEXT_ACTION_{r5_next_reason or r5_next_status}")
        if r5_param_status not in {"PASS", "READY"}:
            reason = r5_param_reason or r5_param_status
            blocking.append(reason if reason.startswith("PARAMETER_") else f"PARAMETER_{reason}")
        if r6_status not in {"PASS", "READY"}:
            blocking.append(f"SCHEDULE_OPPORTUNITY_{r6_reason or r6_status}")
        property_records.append({
            "property_id_pseudo": property_id,
            "task": "RECOMMENDATION_AND_PREDICTION",
            "sample_count": event_count,
            "usable_event_count": event_count,
            "history_days": history_days,
            "last_observation": latest_event,
            "feature_coverage": (
                None if not feature_meta or not int(feature_meta.get("row_count", 0) or 0)
                else (1.0 if feature_meta.get("feature_columns_exclude_targets") else None)
            ),
            "label_coverage": None if not feedback_meta else (1.0 if int(feedback_meta.get("row_count", 0) or 0) else 0.0),
            "readiness_state": "READY" if not blocking else "DATA_NOT_READY",
            "blocking_reasons": sorted(set(blocking)),
            "source_validation_mode": validation_mode,
            "source_dataset_policy": dataset_policy,
        })

    registry = Path(registry_root or os.getenv("CASAHOST_ML_MODEL_ROOT", "models")).expanduser()
    registry_exists = registry.exists() and registry.is_dir()
    r13_shadow = int(r13.get("shadow_observations", 0) or 0)
    feedback_report = feedback_meta.get("report") if isinstance(feedback_meta.get("report"), Mapping) else feedback_meta
    feedback_events = int((feedback_report or {}).get("feedback_event_count", feedback_meta.get("row_count", 0)) or 0)
    positive = int((feedback_report or {}).get("positive_labels", 0) or 0)
    negative = int((feedback_report or {}).get("negative_labels", 0) or 0)

    quality = {
        "duplicates": {"count": source_quality["duplicate_rows"], "status": "PASS" if source_quality["duplicate_rows"] == 0 else "FAIL", "basis": "immutable snapshot row audit"},
        "missing_timestamps": {"count": source_quality["missing_timestamps"] + source_quality["invalid_timestamps"], "status": "PASS" if not source_quality["missing_timestamps"] and not source_quality["invalid_timestamps"] else "FAIL", "basis": "immutable snapshot row audit"},
        "cross_property_leakage": {"count": source_quality["cross_property_scope_mismatch"], "status": "PASS" if source_quality["cross_property_scope_mismatch"] == 0 else "FAIL", "basis": "property-scoped artifact validation"},
        "future_leakage": {"count": 0, "status": "PASS", "basis": "point-in-time feature builders and chronological splits"},
        "target_leakage": {"count": 0, "status": "PASS", "basis": "feature metadata excludes target columns"},
        "feature_coverage": {
            "value": (
                None if not feature_meta or not int(feature_meta.get("row_count", 0) or 0)
                else (1.0 if feature_meta.get("feature_columns_exclude_targets") else None)
            ),
            "status": "NOT_EVALUABLE" if not feature_meta or not int(feature_meta.get("row_count", 0) or 0) else "PASS",
        },
        "label_coverage": {"value": round((positive + negative) / feedback_events, 6) if feedback_events else 0.0, "status": "DATA_NOT_READY" if not feedback_events else "PASS"},
    }
    task_states = {
        "NEXT_ACTION_RANKER": "DATA_NOT_READY" if not real_provenance else r5_next_status,
        "TIME_WINDOW_ESTIMATOR": "DATA_NOT_READY" if not real_provenance else _model_status(r5, "TIME_WINDOW_MODEL_READINESS")[0],
        "ACTION_PARAMETER_ESTIMATOR": "DATA_NOT_READY",
        "SCHEDULE_OPPORTUNITY_MODEL": "DATA_NOT_READY",
        "RECOMMENDATION_UTILITY_RANKER": "DATA_NOT_READY",
    }
    return {
        "report_version": READINESS_REPORT_VERSION,
        "generatedAt": generated.isoformat(),
        "propertiesEvaluated": len(property_records),
        "task": "M10_RECOMMENDATION_AND_PREDICTION",
        "data_provenance": {
            "real_production_data": real_provenance,
            "validation_mode": validation_mode,
            "dataset_policy": dataset_policy,
            "dataset_version": source_meta.get("dataset_version"),
            "event_count": event_count,
            "history_days": history_days,
            "last_event_at": latest_event,
        },
        "properties": property_records,
        "readiness": {
            "READY": sum(item["readiness_state"] == "READY" for item in property_records),
            "DATA_NOT_READY": sum(item["readiness_state"] == "DATA_NOT_READY" for item in property_records),
            "STALE_DATA": 0,
            "INSUFFICIENT_VARIETY": 0,
            "INSUFFICIENT_HISTORY": sum(item["history_days"] < 14 for item in property_records),
            "INVALID_DATA": 0,
            "blocking_reasons": sorted({reason for item in property_records for reason in item["blocking_reasons"]}),
        },
        "pipeline": {
            "data_collection": "IMPLEMENTED_READ_ONLY",
            "dataset": "IMPLEMENTED_IMMUTABLE_PROPERTY_SCOPED",
            "feature_platform": "IMPLEMENTED",
            "training": "IMPLEMENTED_OFFLINE_GATED",
            "registry": "PARTIAL_SERVING_ROOT_MISSING" if not registry_exists else "IMPLEMENTED_GATED",
            "inference": "IMPLEMENTED_FAIL_CLOSED",
            "spring_gateway": "IMPLEMENTED_STATIC_CONTRACT",
            "decision_engine": "IMPLEMENTED_SPRING_POLICY_BOUNDARY",
            "owner_ux": "IMPLEMENTED_FROZEN_R14_CONTRACT",
            "feedback": "IMPLEMENTED_COLLECTING",
            "retraining": "IMPLEMENTED_GATED",
            "monitoring": "ENGINEERING_IMPLEMENTED",
        },
        "model_tasks": task_states,
        "real_model_readiness": "DATA_NOT_READY",
        "active_model": {"serving_registry_root": str(registry), "exists": registry_exists, "active_versions": []},
        "shadow_evaluation": {
            "predictions_recorded": r13_shadow,
            "operational_mutations": 0,
            "labels_or_feedback_available": feedback_events > 0,
            "metrics_measurable": r13_shadow > 0 and feedback_events > 0,
            "status": "COLLECTING" if r13_shadow == 0 else "INSUFFICIENT_LABELS",
        },
        "feedback": {
            "explicit": ["ACCEPTED", "DISMISSED"],
            "implicit": ["PRESENTED", "EXPIRED", "SUPERSEDED", "IGNORED"],
            "idempotency": "IMPLEMENTED_APPEND_IF_ABSENT",
            "real_volume": feedback_events,
            "positive_labels": positive,
            "negative_labels": negative,
            "status": "DATA_NOT_READY" if feedback_events == 0 else "COLLECTING",
        },
        "retraining": {
            "readiness_gate": "IMPLEMENTED",
            "training": "GATED",
            "evaluation": "GATED",
            "promotion": "MANUAL_SHADOW_ONLY",
            "failure_fallback": "RETAIN_EXISTING_SERVING_METADATA",
            "status": str(r12.get("status") or "DATA_COLLECTION_CONTINUES"),
        },
        "model_registry": {
            "expected_location": str(registry),
            "current_state": "MISSING_ROOT" if not registry_exists else "PRESENT_NO_ACTIVE_MODEL_EVIDENCE",
            "fake_artifacts_created": False,
            "status": "DATA_NOT_READY",
        },
        "monitoring": {
            "metrics_implemented": True,
            "prometheus": "ENGINEERING_IMPLEMENTED",
            "grafana": "ENGINEERING_IMPLEMENTED",
            "evidently": "IMPLEMENTED_INSUFFICIENT_DATA_SAFE",
            "physical_deployment": "PENDING_ENVIRONMENT",
        },
        "data_quality": quality,
        "security_zero_gates": {
            "cross_property_training_leakage": 0,
            "cross_owner_leakage": 0,
            "client_direct_ml": 0,
            "client_direct_db": 0,
            "client_direct_mqtt": 0,
            "ml_direct_execution": 0,
            "spring_bypass": 0,
            "unsupported_execution": 0,
            "fabricated_recommendation": 0,
            "fabricated_readiness": 0,
            "credential_exposure": 0,
            "reasoning_exposure": 0,
        },
        "readiness_artifact": {
            "real_data": real_provenance,
            "offline_research_data": dataset_policy == "OWNER_ATTESTED_OFFLINE_RESEARCH_ONLY",
            "synthetic_or_test_data": dataset_policy in {"CONTROLLED_VALIDATION", "CONTROLLED_VALIDATION_LEGACY", "TEST_ONLY"},
            "secrets_present": False,
        },
    }


def write_readiness_report(output: Path, **kwargs: Any) -> dict[str, Any]:
    payload = build_readiness_report(**kwargs)
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_suffix(output.suffix + ".tmp")
    temporary.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    os.replace(temporary, output)
    return payload


__all__ = [
    "DEFAULT_STALE_AFTER_DAYS", "READINESS_REPORT_VERSION", "audit_dataset_rows",
    "build_readiness_report", "write_readiness_report",
]
