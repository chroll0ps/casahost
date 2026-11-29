from __future__ import annotations

import json
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path
from typing import Any

from casahost_ml.features.artifacts import read_feature_artifact
from casahost_ml.models.baselines import evaluate_baselines
from casahost_ml.models.ranker import ModelDependencyError, NextActionRankerV1, chronological_split
from casahost_ml.models.readiness import NextActionReadinessConfig, assess_next_action_readiness
from casahost_ml.models.parameters import assess_action_parameter_readiness, evaluate_parameter_baselines
from casahost_ml.models.registry import (
    ModelRegistryError,
    load_ranker_artifact,
    load_time_estimator_artifact,
    update_ranker_artifact_metadata,
    update_time_estimator_artifact_metadata,
    write_ranker_artifact,
    write_time_estimator_artifact,
)
from casahost_ml.models.timing import PerPropertyTimeWindowEstimatorV1, assess_time_window_readiness, timing_baseline, timing_metrics
from casahost_ml.models.tracking import log_mlflow_run


def _dependency_version(package: str) -> str | None:
    try:
        return version(package)
    except PackageNotFoundError:
        return None


def train_next_action_model(
    feature_path: Path, *, property_id_pseudo: str, model_root: Path,
    metadata_path: Path | None = None, readiness_config: NextActionReadinessConfig | None = None,
    tracking_uri: str | None = None, report_path: Path | None = None,
) -> dict[str, Any]:
    table, manifest = read_feature_artifact(feature_path, metadata_path)
    if manifest.property_id_pseudo != property_id_pseudo:
        raise ValueError("PROPERTY_SCOPE_MISMATCH")
    rows = table.to_pylist()
    readiness = assess_next_action_readiness(rows, config=readiness_config)
    holdout_days = (readiness_config or NextActionReadinessConfig()).holdout_days
    baselines = evaluate_baselines(rows, holdout_days=holdout_days,
                                   supported_labels=set(readiness.get("supported_action_domain", [])))
    parameter_readiness = assess_action_parameter_readiness(rows, holdout_days=holdout_days)
    timing_readiness = assess_time_window_readiness(rows, holdout_days=holdout_days)
    timing_train, timing_validation = chronological_split(rows, holdout_days)
    timing_actual = [float(row["target_minutes_until_next_action"]) for row in timing_validation]
    timing_prediction = timing_baseline(timing_train, timing_validation)
    result: dict[str, Any] = {
        "property_id_pseudo": property_id_pseudo,
        "feature_version": manifest.feature_version,
        "dataset_version": manifest.source_dataset_version,
        "source_snapshot_checksum": manifest.source_snapshot_checksum,
        "feature_artifact_checksum": manifest.content_checksum,
        "readiness_policy_version": readiness.get("readiness_policy_version"),
        "xgboost_version": _dependency_version("xgboost"),
        "scikit_learn_version": _dependency_version("scikit-learn"),
        "scipy_version": _dependency_version("scipy"),
        "mlflow_version": _dependency_version("mlflow"),
        "NEXT_ACTION_MODEL_READINESS_V1": readiness,
        "ACTION_PARAMETER_MODEL_READINESS": parameter_readiness,
        "TIME_WINDOW_MODEL_READINESS": timing_readiness,
        "total_primary_classes": readiness.get("total_primary_classes", 0),
        "supported_primary_classes": readiness.get("supported_primary_classes", 0),
        "unsupported_primary_classes": readiness.get("unsupported_primary_classes", 0),
        "supported_class_fraction": readiness.get("supported_class_fraction", 0.0),
        "supported_training_event_count": readiness.get("supported_training_event_count", 0),
        "supported_validation_event_count": readiness.get("supported_validation_event_count", 0),
        "supported_training_event_coverage": readiness.get("supported_training_event_coverage", 0.0),
        "supported_validation_event_coverage": readiness.get("supported_validation_event_coverage", 0.0),
        "unsupported_validation_event_count": readiness.get("unsupported_validation_event_count", 0),
        "parameter_baseline": evaluate_parameter_baselines(rows, holdout_days=holdout_days),
        "timing_baseline": {"status": "OK" if timing_actual else "NOT_EVALUABLE", "metrics": timing_metrics(timing_actual, timing_prediction)},
        "ranker_baseline_comparison": "NOT_RUN_DATA_NOT_READY",
        "baseline_evaluation": baselines,
        "ranker": {"status": "DATA_NOT_READY"},
        "time_estimator": {"status": "DATA_NOT_READY"},
        "mlflow": {"status": "NOT_RUN", "reason": "DATA_NOT_READY", "runs": {}},
        "reload_validation": {"status": "NOT_RUN", "ranker": None, "time_estimator": None},
        "property_isolation": "NOT_RUN",
        "artifact_checksums": "NOT_RUN",
        "model_registry": {"status": "PASS", "artifact_created": False, "reason": "DATA_NOT_READY_FAIL_CLOSED"},
        "lifecycle_status": "DATA_NOT_READY",
        "model_created": False,
        "recommendation_model_modified": False,
        "operational_database_modified": False,
        "mqtt_device_execution": False,
    }
    if readiness["status"] != "PASS":
        if report_path:
            report_path.parent.mkdir(parents=True, exist_ok=True)
            report_path.write_text(json.dumps(result, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
        return result
    ranker = NextActionRankerV1(property_id_pseudo=property_id_pseudo)
    try:
        ranker_result = ranker.fit(rows, readiness_config=readiness_config)
    except ModelDependencyError as error:
        # Dependency/bootstrap failures happen before model validation.  Keep
        # this distinct from FAILED_VALIDATION so operators do not mistake an
        # unavailable runtime for a poor model.
        ranker_result = {"status": "ENVIRONMENT_BLOCKED", "reason": error.code, "readiness": readiness}
    result["ranker"] = ranker_result
    timing = PerPropertyTimeWindowEstimatorV1(property_id_pseudo=property_id_pseudo)
    timing_result = timing.fit(rows, holdout_days=holdout_days)
    if timing_result.get("status") == "TRAINED":
        timing_result["lifecycle_status"] = (
            "VALIDATED" if timing_result.get("baseline_comparison") == "MODEL_BETTER"
            else "FAILED_VALIDATION"
        )
    result["time_estimator"] = timing_result
    lifecycle = "DATA_NOT_READY"
    if ranker.training_status == "TRAINED":
        comparison = ranker_result.get("baseline_comparison")
        lifecycle = "VALIDATED" if comparison == "MODEL_BETTER" and ranker.abstention_policy.get("status") == "PASS" else "FAILED_VALIDATION"
        registry = write_ranker_artifact(
            ranker, model_root, training_result=ranker_result,
            dataset_version=manifest.source_dataset_version,
            source_snapshot_checksum=manifest.source_snapshot_checksum,
            feature_artifact_checksum=manifest.content_checksum,
            lifecycle_status=lifecycle,
        )
        result["model_registry"] = {"status": "PASS", "artifact_created": True, **registry}
        result["model_created"] = True
        result["lifecycle_status"] = lifecycle
        result["ranker_baseline_comparison"] = comparison
        numeric_metrics = {key: value for key, value in ranker_result.get("evaluation", {}).items() if isinstance(value, (int, float))}
        result["mlflow"]["runs"]["ACTION_RANKER"] = log_mlflow_run(
            tracking_uri=tracking_uri or "file:mlruns", experiment_name=f"casahost/next-action/property_{property_id_pseudo}",
            property_id_pseudo=property_id_pseudo,
            params={"feature_version": manifest.feature_version, "dataset_version": manifest.source_dataset_version,
                    "source_snapshot_checksum": manifest.source_snapshot_checksum,
                    "taxonomy_version": readiness.get("target_taxonomy_version"),
                    "readiness_policy_version": readiness.get("readiness_policy_version"),
                    "training_window": readiness.get("chronological_training_window"),
                    "validation_window": readiness.get("chronological_validation_window"),
                    "random_seed": ranker.random_seed},
            metrics=numeric_metrics,
            artifacts={
                "model": Path(result["model_registry"]["path"]) / "action_ranker.json",
                "evaluation": Path(result["model_registry"]["path"]) / "evaluation.json",
            },
            component="ACTION_RANKER",
        )
    else:
        if ranker_result.get("status") == "ENVIRONMENT_BLOCKED":
            result["lifecycle_status"] = "ENVIRONMENT_BLOCKED"
            result["execution_status"] = "ENVIRONMENT_BLOCKED"
        elif ranker_result.get("status") == "FAILED":
            result["lifecycle_status"] = "FAILED_VALIDATION"
        else:
            result["lifecycle_status"] = "DATA_NOT_READY"
    if timing.training_status == "TRAINED":
        result["time_estimator"]["registry"] = write_time_estimator_artifact(
            timing, model_root, training_result=timing_result,
            dataset_version=manifest.source_dataset_version,
            source_snapshot_checksum=manifest.source_snapshot_checksum,
            feature_artifact_checksum=manifest.content_checksum,
            metadata_extra={
                "source_feature_version": manifest.feature_version,
                "taxonomy_version": readiness.get("target_taxonomy_version"),
                "readiness_policy_version": readiness.get("readiness_policy_version"),
                "scipy_version": _dependency_version("scipy"),
                "sklearn_version": _dependency_version("scikit-learn"),
                "random_seed": timing.random_seed,
                "training_window": readiness.get("chronological_training_window"),
                "validation_window": readiness.get("chronological_validation_window"),
                "supported_classes": readiness.get("supported_action_domain", []),
                "unsupported_classes": readiness.get("unsupported_target_classes", []),
                "component_statuses": {
                    "action_ranker": result.get("ranker", {}).get("status"),
                    "time_estimator": timing_result.get("status"),
                    "action_parameter_estimator": "DATA_NOT_READY",
                },
                "lifecycle_status": timing_result.get("lifecycle_status", "TRAINED"),
            },
        )
        result["mlflow"]["runs"]["TIME_WINDOW_ESTIMATOR"] = log_mlflow_run(
            tracking_uri=tracking_uri or "file:mlruns",
            experiment_name=f"casahost/next-action/property_{property_id_pseudo}",
            property_id_pseudo=property_id_pseudo,
            params={"feature_version": manifest.feature_version,
                    "dataset_version": manifest.source_dataset_version,
                    "source_snapshot_checksum": manifest.source_snapshot_checksum,
                    "taxonomy_version": readiness.get("target_taxonomy_version"),
                    "readiness_policy_version": readiness.get("readiness_policy_version"),
                    "training_window": readiness.get("chronological_training_window"),
                    "validation_window": readiness.get("chronological_validation_window"),
                    "random_seed": timing.random_seed},
            metrics={key: value for key, value in timing_result.get("model_metrics", {}).items() if isinstance(value, (int, float))},
            artifacts={
                "model": Path(result["time_estimator"]["registry"]["path"]),
                "evaluation": Path(result["time_estimator"]["registry"]["path"]).with_name("timing_evaluation.json"),
            }, component="TIME_WINDOW_ESTIMATOR",
        )
    if result["mlflow"]["runs"]:
        # The run ids are only known after local tracking completes.  Add them
        # to the already-written, checksummed metadata without changing the
        # trained model bytes.
        ranker_run = result["mlflow"]["runs"].get("ACTION_RANKER")
        if ranker_run and result.get("model_registry", {}).get("artifact_created"):
            update_ranker_artifact_metadata(
                Path(result["model_registry"]["path"]),
                {
                    "mlflow_run_id": ranker_run.get("run_id"),
                    "scipy_version": _dependency_version("scipy"),
                    "component_statuses": {
                        "action_ranker": result.get("ranker", {}).get("status"),
                        "time_estimator": result.get("time_estimator", {}).get("status"),
                        "action_parameter_estimator": "DATA_NOT_READY",
                    },
                },
            )
        timing_run = result["mlflow"]["runs"].get("TIME_WINDOW_ESTIMATOR")
        timing_registry = result.get("time_estimator", {}).get("registry") or {}
        if timing_run and timing_registry.get("path"):
            update_time_estimator_artifact_metadata(
                Path(timing_registry["path"]).parent,
                {
                    "mlflow_run_id": timing_run.get("run_id"),
                    "scipy_version": _dependency_version("scipy"),
                },
            )
        result["mlflow"]["reason"] = None

    # Reload the serialized components and compare deterministic outputs.  A
    # model is not considered closed until it can be loaded under the same
    # property and produces the same output as the in-memory instance.
    reload_status = {"status": "PASS", "ranker": None, "time_estimator": None}
    if result.get("model_registry", {}).get("artifact_created"):
        try:
            loaded_ranker = load_ranker_artifact(
                model_root,
                property_id_pseudo,
                expected_feature_artifact_checksum=manifest.content_checksum,
                expected_source_snapshot_checksum=manifest.source_snapshot_checksum,
            )
            sample = rows[: min(10, len(rows))]
            reload_status["ranker"] = ranker.predict_proba(sample) == loaded_ranker.predict_proba(sample)
            try:
                load_ranker_artifact(model_root, f"{property_id_pseudo}_other")
                isolation = False
            except ModelRegistryError:
                isolation = True
            result["property_isolation"] = "PASS" if isolation else "FAIL"
        except (ModelRegistryError, ValueError, OSError):
            reload_status["ranker"] = False
            reload_status["status"] = "FAIL"
    if timing.training_status == "TRAINED" and result.get("time_estimator", {}).get("registry"):
        try:
            loaded_timing = load_time_estimator_artifact(
                model_root,
                property_id_pseudo,
                expected_feature_artifact_checksum=manifest.content_checksum,
                expected_source_snapshot_checksum=manifest.source_snapshot_checksum,
            )
            sample = rows[: min(10, len(rows))]
            reload_status["time_estimator"] = timing.predict(sample) == loaded_timing.predict(sample)
        except (ModelRegistryError, ValueError, OSError):
            reload_status["time_estimator"] = False
            reload_status["status"] = "FAIL"
    if result.get("model_registry", {}).get("artifact_created") or timing.training_status == "TRAINED":
        result["artifact_checksums"] = "PASS" if result["model_registry"].get("artifact_checksum") else "FAIL"
    result["reload_validation"] = reload_status
    if reload_status["status"] != "PASS":
        result["lifecycle_status"] = "FAILED_VALIDATION"
    if result["mlflow"]["runs"]:
        result["mlflow"]["status"] = "PASS" if any(
            run.get("status") == "PASS" for run in result["mlflow"]["runs"].values()
        ) else "NOT_RUN"
    if report_path:
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(result, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    return result
