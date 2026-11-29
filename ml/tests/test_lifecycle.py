from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from casahost_ml.lifecycle import (
    ExecutionStatus,
    LifecycleState,
    ModelFamily,
    ModelRegistry,
    RetrainingPolicy,
    TrainingLock,
    chronological_validation,
    compare_baseline,
    evaluate_candidate,
    evaluate_readiness,
    retraining_flow,
    readiness_scan,
    run_property_dry_run,
)


def _rows(count: int = 12) -> list[dict]:
    return [
        {
            "feature_row_id": f"row-{index}",
            "observation_local_date": f"2026-09-{index + 1:02d}",
            "observation_cutoff_utc": f"2026-09-{index + 1:02d}T10:00:00+00:00",
        }
        for index in range(count)
    ]


def test_readiness_gates_data_not_ready_without_training(tmp_path: Path):
    decision = evaluate_readiness("property-a", ModelFamily.SCHEDULE_OPPORTUNITY_MODEL, {"status": "NOT_READY", "reason": "NO_CANDIDATES"})
    assert decision["status"] == "NOT_READY"
    result = retraining_flow(
        property_id_pseudo="property-a", model_family=ModelFamily.SCHEDULE_OPPORTUNITY_MODEL,
        trigger_reason="SCHEDULED_INTERVAL", readiness_report={"status": "NOT_READY", "reason": "NO_CANDIDATES"},
        registry_root=tmp_path / "registry",
    )
    assert result["status"] == ExecutionStatus.SKIPPED_DATA_NOT_READY.value
    assert result["training_attempted"] is False


def test_test_only_lifecycle_validated_then_shadow_and_never_active(tmp_path: Path):
    result = retraining_flow(
        property_id_pseudo="property-a", model_family=ModelFamily.NEXT_ACTION_RANKER,
        trigger_reason="MANUAL_ADMIN_TRIGGER", readiness_report={"status": "READY"},
        rows=_rows(), registry_root=tmp_path / "registry", test_only=True,
        candidate_metrics={"precision": 0.9}, baseline_metrics={"precision": 0.5},
        request_shadow=True,
    )
    assert result["status"] == ExecutionStatus.SHADOW.value
    assert result["training_attempted"] is True
    assert result["automatic_active_promotion"] is False
    state = ModelRegistry(tmp_path / "registry").status("property-a", ModelFamily.NEXT_ACTION_RANKER)
    assert state["lifecycle_status"] == LifecycleState.SHADOW.value
    assert state.get("active_version") is None


def test_retry_same_logical_run_does_not_create_second_candidate(tmp_path: Path):
    kwargs = dict(
        property_id_pseudo="property-a", model_family=ModelFamily.NEXT_ACTION_RANKER,
        trigger_reason="MANUAL_ADMIN_TRIGGER", readiness_report={"status": "READY"},
        rows=_rows(), registry_root=tmp_path / "registry", test_only=True,
        candidate_metrics={"precision": 0.9}, baseline_metrics={"precision": 0.5},
    )
    first = retraining_flow(**kwargs)
    second = retraining_flow(**kwargs)
    assert first["candidate_version"] == "v1"
    assert second["candidate_version"] == "v1"
    assert second["idempotent_replay"] is True
    assert ModelRegistry(tmp_path / "registry").status("property-a", ModelFamily.NEXT_ACTION_RANKER)["candidate_versions"] == ["v1"]


def test_baseline_wins_and_old_registry_remains_untouched(tmp_path: Path):
    result = retraining_flow(
        property_id_pseudo="property-a", model_family=ModelFamily.TIME_WINDOW_ESTIMATOR,
        trigger_reason="MANUAL_ADMIN_TRIGGER", readiness_report={"status": "READY"},
        rows=_rows(), registry_root=tmp_path / "registry", test_only=True,
        candidate_metrics={"mae_minutes": 20}, baseline_metrics={"mae_minutes": 10},
    )
    assert result["status"] == ExecutionStatus.VALIDATION_FAILED.value
    assert result["training_attempted"] is True
    state = ModelRegistry(tmp_path / "registry").status("property-a", ModelFamily.TIME_WINDOW_ESTIMATOR)
    assert state["lifecycle_status"] == LifecycleState.FAILED_VALIDATION.value
    assert state.get("active_version") is None


def test_failed_training_preserves_serving_metadata(tmp_path: Path):
    def failing_trainer(**_kwargs):
        return {"status": "TRAINING_FAILED", "reason": "INFRASTRUCTURE_FAILED"}

    result = retraining_flow(
        property_id_pseudo="property-a", model_family=ModelFamily.NEXT_ACTION_RANKER,
        trigger_reason="MANUAL_ADMIN_TRIGGER", readiness_report={"status": "READY"},
        rows=_rows(), registry_root=tmp_path / "registry", trainer=failing_trainer,
        existing={},
    )
    assert result["training_attempted"] is True
    assert result["status"] == "TRAINING_FAILED"
    state = ModelRegistry(tmp_path / "registry").status("property-a", ModelFamily.NEXT_ACTION_RANKER)
    assert state["lifecycle_status"] == LifecycleState.FAILED_TRAINING.value
    assert state.get("active_version") is None


def test_property_scope_and_chronological_validation():
    with pytest.raises(ValueError, match="PROPERTY_ID_REQUIRED"):
        evaluate_readiness("", ModelFamily.NEXT_ACTION_RANKER, {"status": "READY"})
    report = chronological_validation(_rows(12), holdout_days=3)
    assert report["status"] == "OK"
    assert report["training_window"]["end"] < report["validation_window"]["start"]
    assert compare_baseline({"precision": 0.8}, {"precision": 0.8}) == "NO_MEANINGFUL_IMPROVEMENT"


def test_same_property_lock_and_different_property_independence(tmp_path: Path):
    first = TrainingLock(tmp_path, "property-a", ModelFamily.NEXT_ACTION_RANKER)
    first.__enter__()
    try:
        with pytest.raises(RuntimeError, match="TRAINING_LOCK_BUSY"):
            with TrainingLock(tmp_path, "property-a", ModelFamily.NEXT_ACTION_RANKER):
                pass
        with TrainingLock(tmp_path, "property-b", ModelFamily.NEXT_ACTION_RANKER):
            pass
    finally:
        first.__exit__(None, None, None)


def test_real_property_dry_run_skips_without_training(tmp_path: Path):
    reports = tmp_path / "reports"
    reports.mkdir()
    (reports / "r5_3-real-model-report.json").write_text(json.dumps({
        "property_id_pseudo": "pro_765e60a22d9cf236aff0b77f",
        "NEXT_ACTION_MODEL_READINESS_V1": {"status": "PASS"},
        "TIME_WINDOW_MODEL_READINESS": {"status": "READY"},
        "ACTION_PARAMETER_MODEL_READINESS": {"status": "NOT_READY", "reason": "PARAMETER_GATES_NOT_MET"},
    }), encoding="utf-8")
    (reports / "r6-real-model-report.json").write_text(json.dumps({
        "property_id_pseudo": "pro_765e60a22d9cf236aff0b77f",
        "SCHEDULE_RECOMMENDATION_MODEL_READINESS_V1": {"status": "NOT_READY", "reason": "NO_CANDIDATES"},
    }), encoding="utf-8")
    result = run_property_dry_run(property_id_pseudo="pro_765e60a22d9cf236aff0b77f", reports_root=reports, registry_root=tmp_path / "registry")
    assert result["training_started"] is False
    assert result["model_activation"] is False
    assert all(item["training_attempted"] is False for item in result["families"].values())


def test_readiness_scan_is_evaluation_only():
    result = readiness_scan(["property-b", "property-a"], {
        "property-a": {ModelFamily.NEXT_ACTION_RANKER.value: {"status": "NOT_READY"}},
        "property-b": {ModelFamily.NEXT_ACTION_RANKER.value: {"status": "READY"}},
    })
    assert len(result) == 10
    assert all(item["model_family"] for item in result)
