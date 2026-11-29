from __future__ import annotations

"""R5.1 taxonomy repair evaluation with independent, fail-closed components."""

import json
from pathlib import Path
from typing import Any

from casahost_ml.features.artifacts import read_feature_artifact
from casahost_ml.models.baselines import evaluate_baselines
from casahost_ml.models.hierarchical import assess_hierarchical_readiness
from casahost_ml.models.parameters import ActionParameterReadinessConfig, ActionParameterEstimatorV1, evaluate_parameter_baselines
from casahost_ml.models.readiness import NextActionReadinessConfig
from casahost_ml.models.taxonomy import TARGET_TAXONOMY_VERSION, taxonomy_dimension_report
from casahost_ml.models.ranker import chronological_split
from casahost_ml.models.timing import PerPropertyTimeWindowEstimatorV1, timing_baseline, timing_metrics


def evaluate_r5_1_taxonomy(
    feature_path: Path, *, property_id_pseudo: str,
    metadata_path: Path | None = None, report_path: Path | None = None,
    readiness_config: NextActionReadinessConfig | None = None,
) -> dict[str, Any]:
    table, manifest = read_feature_artifact(feature_path, metadata_path)
    if manifest.property_id_pseudo != property_id_pseudo:
        raise ValueError("PROPERTY_SCOPE_MISMATCH")
    rows = table.to_pylist()
    readiness = assess_hierarchical_readiness(
        rows, readiness_config=readiness_config,
        parameter_config=ActionParameterReadinessConfig(),
    )
    ranker = readiness["NEXT_ACTION_RANKER_READINESS"]
    parameter = readiness["ACTION_PARAMETER_MODEL_READINESS"]
    timing = readiness["TIME_WINDOW_MODEL_READINESS"]
    holdout_days = (readiness_config or NextActionReadinessConfig()).holdout_days
    baseline_evaluation = evaluate_baselines(rows, holdout_days=holdout_days)
    train, validation = chronological_split(rows, holdout_days)
    timing_actual = [float(row["target_minutes_until_next_action"]) for row in validation]
    timing_predictions = timing_baseline(train, validation)
    result: dict[str, Any] = {
        "property_id_pseudo": property_id_pseudo,
        "feature_version": manifest.feature_version,
        "dataset_version": manifest.source_dataset_version,
        "source_snapshot_checksum": manifest.source_snapshot_checksum,
        "feature_artifact_checksum": manifest.content_checksum,
        "taxonomy_version": TARGET_TAXONOMY_VERSION,
        "legacy_r4_target_representation": {
            "r4_diagnostic_classes": taxonomy_dimension_report(rows)["r4_diagnostic_target_classes"],
            "r5_flat_classes": taxonomy_dimension_report(rows)["r5_flat_target_classes"],
        },
        "target_taxonomy": taxonomy_dimension_report(rows),
        "NEXT_ACTION_RANKER_READINESS": ranker,
        "ACTION_PARAMETER_MODEL_READINESS": parameter,
        "TIME_WINDOW_MODEL_READINESS": timing,
        "baseline_evaluation": baseline_evaluation,
        "ranker_baseline_metrics": baseline_evaluation.get("baselines", {}),
        "ranker_model_metrics": "NOT_RUN_R5_1_DATA_GATE" if ranker.get("status") != "PASS" else "NOT_RUN_R5_1_DIAGNOSTIC",
        "ranker_baseline_comparison": "NOT_RUN_DATA_NOT_READY" if ranker.get("status") != "PASS" else "NOT_RUN_R5_1_DIAGNOSTIC",
        "parameter_baseline": evaluate_parameter_baselines(rows, holdout_days=holdout_days),
        "timing_baseline": {
            "status": "OK" if timing_actual and any(value is not None for value in timing_predictions) else "NOT_EVALUABLE",
            "metrics": timing_metrics(timing_actual, timing_predictions),
        },
        "timing_model_metrics": "NOT_RUN_R5_1_DIAGNOSTIC",
        "hierarchical_prediction_contract": {
            "version": "HierarchicalNextActionPredictionV1",
            "action_prediction": "required when ranker predicts",
            "parameter_prediction": "optional and independently abstaining",
            "timing_prediction": "optional and independently abstaining",
            "execution": "NONE",
        },
        "registry_plan": {
            "property_scoped": True,
            "components": ["action_ranker", "parameter_models/capability_<name>", "time_estimator"],
            "shared_source_checksum": manifest.source_snapshot_checksum,
        },
        "models_trained": False,
        "recommendation_domain_modified": False,
        "operational_database_modified": False,
        "mqtt_device_execution": False,
    }
    result["parameter_models"] = {
        identity: {"status": "DATA_NOT_READY", "readiness": item}
        for identity, item in parameter.get("components", {}).items()
    }
    for identity, item in parameter.get("components", {}).items():
        if item.get("status") == "READY":
            estimator = ActionParameterEstimatorV1(property_id_pseudo, identity)
            result["parameter_models"][identity] = {
                "status": estimator.fit(rows, holdout_days=holdout_days).get("status", "DATA_NOT_READY"),
                "readiness": item,
            }
    timing_estimator = PerPropertyTimeWindowEstimatorV1(property_id_pseudo=property_id_pseudo)
    result["time_estimator"] = timing_estimator.fit(rows, holdout_days=holdout_days)
    result["models_trained"] = (
        result["time_estimator"].get("status") == "TRAINED"
        or any(item.get("status") == "TRAINED" for item in result["parameter_models"].values())
    )
    # Data gates are intentionally independent.  This lets a future time or
    # parameter component become ready without forcing a weak action ranker.
    result["NEXT_ACTION_RANKER_READINESS_STATUS"] = "READY" if ranker.get("status") == "PASS" else "NOT_READY"
    result["ACTION_PARAMETER_MODEL_READINESS_STATUS"] = parameter.get("status", "NOT_READY")
    result["TIME_WINDOW_MODEL_READINESS_STATUS"] = timing.get("status", "NOT_READY")
    result["overall_status"] = "READY" if all(
        value == "READY" for value in (
            result["NEXT_ACTION_RANKER_READINESS_STATUS"],
            result["ACTION_PARAMETER_MODEL_READINESS_STATUS"],
            result["TIME_WINDOW_MODEL_READINESS_STATUS"],
        )
    ) else "DATA_NOT_READY"
    if report_path:
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(result, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    return result
