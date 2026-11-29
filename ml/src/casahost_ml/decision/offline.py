from __future__ import annotations

"""Read-only R7 dry-run against existing local R5/R6 artifacts."""

import json
from pathlib import Path
from typing import Any

from casahost_ml.decision.engine import (
    DecisionContext,
    DecisionInput,
    DecisionType,
    PersonalizedDecisionEngineV1,
)
from casahost_ml.features.artifacts import read_feature_artifact
from casahost_ml.models.registry import ModelRegistryError, load_ranker_artifact


def run_offline_dry_run(*, property_id_pseudo: str, next_action_features: Path,
                        next_action_model_root: Path, schedule_features: Path,
                        schedule_metadata: Path | None = None) -> dict[str, Any]:
    engine = PersonalizedDecisionEngineV1()
    context = DecisionContext(property_id_pseudo=property_id_pseudo)
    prediction_result: dict[str, Any] = {"decision": "NONE", "reason": "NO_FEATURE_ROW"}
    try:
        next_table, next_manifest = read_feature_artifact(next_action_features)
        next_rows = next_table.to_pylist()
        if next_rows:
            ranker = load_ranker_artifact(next_action_model_root, property_id_pseudo,
                                          expected_feature_artifact_checksum=next_manifest.content_checksum,
                                          expected_source_snapshot_checksum=next_manifest.source_snapshot_checksum)
            prediction = ranker.predict_one(next_rows[0])
            source_metadata = json.loads((next_action_model_root / "next-action" / f"property_{property_id_pseudo}" / "model_v1" / "metadata.json").read_text(encoding="utf-8"))
            decision = engine.evaluate(DecisionInput(
                property_id_pseudo=property_id_pseudo,
                decision_type=DecisionType.NEXT_ACTION_INSIGHT,
                intelligence=prediction,
                source_type="XGBOOST_ACTION_RANKER",
                source_model_family="NEXT_ACTION",
                source_model_version=prediction.model_version,
                source_component_status=str(source_metadata.get("lifecycle_status", ranker.training_status)),
                source_feature_version=prediction.feature_version,
                evidence_quality="OFFLINE_VALIDATED",
            ), context)
            prediction_result = decision.model_dump(mode="json")
    except (OSError, ValueError, ModelRegistryError) as error:
        prediction_result = {"decision": "NONE", "reason": getattr(error, "code", type(error).__name__)}

    recommendation_result: dict[str, Any] = {"decision": "NONE", "reason": "NO_REAL_CANDIDATE"}
    try:
        schedule_table, schedule_manifest = read_feature_artifact(schedule_features, schedule_metadata)
        schedule_rows = schedule_table.to_pylist()
        if schedule_rows:
            row = schedule_rows[0]
            recommendation = {
                **row,
                "prediction_decision": "RECOMMEND",
                "model_score": None,
                "feature_version": schedule_manifest.feature_version,
                "target_version": "routine_persistence_v1",
                "explanation_factors": {
                    "observed_on_n_days": row.get("distinct_local_days", 0),
                    "usually_around_local_time": row.get("representative_local_time"),
                    "time_dispersion_minutes": row.get("circular_time_dispersion_minutes", 0),
                    "occurrence_ratio": row.get("occurrence_ratio", 0),
                    "recent_occurrences": row.get("recent_occurrence_count", 0),
                    "routine_persistence": "ROUTINE_PERSISTENCE",
                },
            }
            decision = engine.evaluate(DecisionInput(
                property_id_pseudo=property_id_pseudo,
                decision_type=DecisionType.SCHEDULE_OPPORTUNITY,
                intelligence=recommendation,
                source_type="DETERMINISTIC_SCHEDULE_BASELINE",
                source_model_family="SCHEDULE_OPPORTUNITY",
                source_model_version="deterministic_schedule_baseline_v1",
                source_component_status="BASELINE_ELIGIBLE" if row.get("eligibility_state") == "ELIGIBLE" else "DATA_NOT_READY",
                source_feature_version=schedule_manifest.feature_version,
                evidence_quality="OFFLINE_BASELINE",
                deterministic=True,
            ), context)
            recommendation_result = decision.model_dump(mode="json")
    except (OSError, ValueError) as error:
        recommendation_result = {"decision": "NONE", "reason": type(error).__name__}

    return {
        "property_id_pseudo": property_id_pseudo,
        "prediction_decision": prediction_result,
        "recommendation_decision": recommendation_result,
        "operational_database_modified": False,
        "mqtt_device_execution": False,
        "execution_started": False,
    }

