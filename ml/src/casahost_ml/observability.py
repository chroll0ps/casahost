"""R13 monitoring, drift and readiness diagnostics.

This module is intentionally read-only with respect to CASAHOST operational
state.  It turns immutable R10/R11/R12 artifacts into safe operator reports,
and exposes a small Evidently adapter that is property/model-version scoped.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping

from .api.metrics import record_drift_status

FORBIDDEN_METRIC_LABELS = {
    "property", "property_id", "property_id_pseudo", "device", "device_id",
    "device_id_pseudo", "owner", "owner_id", "recommendation_id", "request_id",
    "correlation_id", "trace_id", "artifact_hash", "checksum", "token",
}
DRIFT_STATUSES = {"NO_SIGNAL", "INSUFFICIENT_DATA", "STABLE", "POTENTIAL_DRIFT", "SIGNIFICANT_DRIFT"}


def audit_metric_cardinality(label_contract: Mapping[str, tuple[str, ...]]) -> dict[str, Any]:
    """Validate that all metric labels are bounded platform dimensions."""
    violations = {
        name: sorted(set(labels).intersection(FORBIDDEN_METRIC_LABELS))
        for name, labels in label_contract.items()
        if set(labels).intersection(FORBIDDEN_METRIC_LABELS)
    }
    return {"status": "PASS" if not violations else "FAIL", "violations": violations}


def _read_json(path: Path) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def real_property_monitoring(reports_root: Path, property_id_pseudo: str) -> dict[str, Any]:
    """Build a safe, artifact-backed monitoring view for one property."""
    r12 = _read_json(reports_root / "r12.1-prefect-dry-run.json") or _read_json(reports_root / "r12-dry-run-report.json")
    families = r12.get("families", {})
    r5 = _read_json(reports_root / "r5_3-final2.json")
    r6 = _read_json(reports_root / "r6-real-model-report.json")
    feedback = _read_json(reports_root / "feedback-readiness.json")
    ranker_version = None
    registry_path = (r5.get("model_registry") or {}).get("path")
    if registry_path:
        metadata_path = Path(registry_path) / "metadata.json"
        if not metadata_path.is_absolute() and not metadata_path.is_file():
            parts = metadata_path.parts
            metadata_path = reports_root.parent / Path(*parts[1:]) if parts and parts[0].lower() == "ml" else reports_root.parent / metadata_path
        ranker_version = _read_json(metadata_path).get("model_version")
    return {
        "property_id_pseudo": property_id_pseudo,
        "service_state": "ARTIFACT_DIAGNOSTICS_ONLY",
        "model_versions": {
            "NEXT_ACTION_RANKER": ranker_version,
            "SCHEDULE_OPPORTUNITY_MODEL": r6.get("real_model") if r6.get("model_created") else None,
        },
        "r10_qualification": "COLLECTING",
        "shadow_observations": 0,
        "feedback_labels": int(feedback.get("positive_labels", 0) or 0) + int(feedback.get("negative_labels", 0) or 0),
        "retraining": {
            family: {
                "status": item.get("status"),
                "training_attempted": bool(item.get("training_attempted")),
            }
            for family, item in families.items()
        },
        "drift": "INSUFFICIENT_DATA",
        "operational_database_modified": False,
        "mqtt_device_execution": False,
    }


def _strip_unsafe_columns(frame):
    excluded = {"property_id_pseudo", "property_id", "device_id_pseudo", "device_id", "owner_id", "request_id", "trace_id"}
    return frame.drop(columns=[column for column in frame.columns if str(column).lower() in excluded], errors="ignore")


def evaluate_evidently_drift(
    reference,
    current,
    *,
    property_id_pseudo: str,
    model_version: str,
    minimum_observations: int = 20,
    output_json: Path | None = None,
) -> dict[str, Any]:
    """Run a real Evidently data-drift report or abstain safely.

    Both frames must represent the same property's model lineage.  The
    function intentionally returns INSUFFICIENT_DATA before importing or
    executing Evidently, so zero-observation production windows cannot yield a
    misleading 0%/100% quality result.
    """
    reference_count = int(len(reference))
    current_count = int(len(current))
    base = {
        "property_id_pseudo": property_id_pseudo,
        "model_version": model_version,
        "reference_count": reference_count,
        "current_count": current_count,
        "status": "INSUFFICIENT_DATA",
        "drift_signal": None,
        "report_path": str(output_json) if output_json else None,
    }
    if reference_count < minimum_observations or current_count < minimum_observations:
        record_drift_status("INSUFFICIENT_DATA")
        return base
    try:
        from evidently import Report
        from evidently.presets import DataDriftPreset

        reference_safe = _strip_unsafe_columns(reference)
        current_safe = _strip_unsafe_columns(current)
        report = Report([DataDriftPreset()])
        result = report.run(current_data=current_safe, reference_data=reference_safe)
        if output_json:
            output_json.parent.mkdir(parents=True, exist_ok=True)
            result.save_json(str(output_json))
        payload = result.dict() if hasattr(result, "dict") else {}
        summary = payload.get("metrics", []) if isinstance(payload, dict) else []
        drifted = []
        for item in summary:
            if not isinstance(item, dict):
                continue
            name = str(item.get("metric_name", ""))
            value = item.get("value")
            if name.startswith("DriftedColumnsCount") and isinstance(value, dict) and float(value.get("share", 0)) >= 0.5:
                drifted.append(item)
            elif name.startswith("ValueDrift") and isinstance(value, (int, float)) and float(value) < 0.05:
                drifted.append(item)
        base["status"] = "POTENTIAL_DRIFT" if drifted else "STABLE"
        base["drift_signal"] = "POTENTIAL_DRIFT" if drifted else "NO_SIGNAL"
        record_drift_status(base["status"])
        base["evidently_version"] = _evidently_version()
        base["metric_count"] = len(summary)
        return base
    except Exception as exc:
        # Monitoring failure is isolated from inference and lifecycle logic.
        base["status"] = "NO_SIGNAL"
        record_drift_status("NO_SIGNAL")
        base["runtime_error"] = type(exc).__name__
        base["evidently_version"] = _evidently_version()
        return base


def _evidently_version() -> str | None:
    try:
        from importlib.metadata import version
        return version("evidently")
    except Exception:
        return None


def drift_to_r12_trigger(diagnostic: Mapping[str, Any]) -> dict[str, Any]:
    """Emit a monitoring signal only; R12 still applies its own gates."""
    status = str(diagnostic.get("status", "INSUFFICIENT_DATA"))
    return {
        "trigger_type": "DRIFT_SIGNAL",
        "signal": "POTENTIAL_DRIFT" if status in {"POTENTIAL_DRIFT", "SIGNIFICANT_DRIFT"} else None,
        "status": status,
        "automatic_retraining": False,
    }


def monitoring_report(reports_root: Path, property_id_pseudo: str) -> dict[str, Any]:
    return real_property_monitoring(reports_root, property_id_pseudo)


__all__ = [
    "DRIFT_STATUSES", "FORBIDDEN_METRIC_LABELS", "audit_metric_cardinality",
    "drift_to_r12_trigger", "evaluate_evidently_drift", "monitoring_report",
    "real_property_monitoring",
]
