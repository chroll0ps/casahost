from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from casahost_ml.evaluation.m10_readiness import (
    READINESS_REPORT_VERSION,
    audit_dataset_rows,
    build_readiness_report,
    write_readiness_report,
)


def _row(event_id: str, *, property_id: str = "property-a", minute: int = 0) -> dict:
    return {
        "dataset_event_id": event_id,
        "property_id_pseudo": property_id,
        "requested_at_utc": f"2026-01-01T00:{minute:02d}:00+00:00",
        "source_event_at_utc": f"2026-01-01T00:{minute:02d}:00+00:00",
        "observation_cutoff_utc": "2026-01-01T01:00:00+00:00",
        "label": "POSITIVE",
    }


def test_dataset_audit_detects_duplicates_scope_and_future_rows() -> None:
    rows = [_row("same", minute=1), _row("same", minute=2), _row("other", property_id="property-b", minute=3)]
    rows[0]["source_event_at_utc"] = "2026-01-01T02:00:00+00:00"
    result = audit_dataset_rows(rows, property_id_pseudo="property-a", feature_columns=["feature"], target_columns=["label"])
    assert result["duplicate_rows"] == 1
    assert result["cross_property_scope_mismatch"] == 1
    assert result["future_leakage"] == 1
    assert result["target_leakage"]["status"] == "PASS"
    assert result["quality_status"] == "FAIL"


def test_dataset_audit_does_not_claim_quality_without_rows() -> None:
    result = audit_dataset_rows([])
    assert result["quality_status"] == "NOT_EVALUABLE"
    assert result["future_leakage_status"] == "NOT_EVALUABLE"
    assert result["feature_coverage"] is None


def test_readiness_report_preserves_data_not_ready_without_real_provenance(tmp_path: Path) -> None:
    artifacts = tmp_path / "artifacts"
    snapshots = tmp_path / "snapshots"
    artifacts.mkdir()
    snapshots.mkdir()
    (artifacts / "r5_3-real-model-report.json").write_text(json.dumps({
        "property_id_pseudo": "property-a",
        "NEXT_ACTION_MODEL_READINESS_V1": {"status": "PASS"},
        "ACTION_PARAMETER_MODEL_READINESS": {"status": "NOT_READY", "reason": "PARAMETER_GATES_NOT_MET"},
    }), encoding="utf-8")
    (artifacts / "r6-real-model-report.json").write_text(json.dumps({
        "property_id_pseudo": "property-a",
        "SCHEDULE_RECOMMENDATION_MODEL_READINESS_V1": {"status": "NOT_READY", "reason": "NO_CANDIDATES"},
    }), encoding="utf-8")
    (snapshots / "owner_behavior_validation_v2.metadata.json").write_text(json.dumps({
        "dataset_version": "owner_behavior_validation_v2",
        "validation_mode": "OWNER_BEHAVIOR_VALIDATION",
        "dataset_policy": "OWNER_ATTESTED_OFFLINE_RESEARCH_ONLY",
        "property_count": 1,
        "row_count": 12,
        "distinct_local_dates": 5,
    }), encoding="utf-8")
    report = build_readiness_report(artifacts_root=artifacts, snapshots_root=snapshots, registry_root=tmp_path / "models")
    assert report["report_version"] == READINESS_REPORT_VERSION
    assert report["readiness"]["READY"] == 0
    assert report["readiness"]["DATA_NOT_READY"] == 1
    assert report["real_model_readiness"] == "DATA_NOT_READY"
    assert report["model_registry"]["fake_artifacts_created"] is False
    assert report["security_zero_gates"]["fabricated_readiness"] == 0


def test_readiness_report_is_sanitized_and_atomic(tmp_path: Path) -> None:
    output = tmp_path / "m10.json"
    payload = write_readiness_report(output, artifacts_root=tmp_path / "missing-artifacts", snapshots_root=tmp_path / "missing-snapshots")
    text = output.read_text(encoding="utf-8")
    assert json.loads(text)["readiness_artifact"]["secrets_present"] is False
    assert "api_key" not in text.lower()
    assert payload["readiness_artifact"]["real_data"] is False
    assert not list(tmp_path.glob("*.tmp"))


def test_generated_at_accepts_timezone_aware_value(tmp_path: Path) -> None:
    report = build_readiness_report(
        artifacts_root=tmp_path / "a", snapshots_root=tmp_path / "s",
        generated_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
    )
    assert report["generatedAt"] == "2026-01-01T00:00:00+00:00"
