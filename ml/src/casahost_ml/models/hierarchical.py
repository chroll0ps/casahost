from __future__ import annotations

"""R5.1 orchestration for independent hierarchical readiness/components."""

from datetime import datetime, timezone
from typing import Mapping, Sequence

from casahost_ml.features.contracts import stable_id
from casahost_ml.models.contracts import (
    HierarchicalNextActionPredictionV1,
    ParameterPrediction,
    PredictedAction,
    PredictionDecision,
    TimingPrediction,
)
from casahost_ml.models.parameters import ActionParameterReadinessConfig, assess_action_parameter_readiness
from casahost_ml.models.readiness import NextActionReadinessConfig, assess_next_action_readiness
from casahost_ml.models.taxonomy import TARGET_TAXONOMY_VERSION, primary_action_identity
from casahost_ml.models.timing import assess_time_window_readiness


def build_action_target_mapping(rows: Sequence[Mapping[str, object]]) -> dict[str, int]:
    """Return a deterministic primary-target mapping independent of row order."""
    return {label: index for index, label in enumerate(sorted({primary_action_identity(row) for row in rows}))}


def assess_hierarchical_readiness(
    rows: Sequence[Mapping[str, object]], *,
    readiness_config: NextActionReadinessConfig | None = None,
    parameter_config: ActionParameterReadinessConfig | None = None,
) -> dict:
    ranker = assess_next_action_readiness(rows, config=readiness_config)
    holdout = (readiness_config or NextActionReadinessConfig()).holdout_days
    parameter = assess_action_parameter_readiness(rows, holdout_days=holdout, config=parameter_config)
    timing = assess_time_window_readiness(rows, holdout_days=holdout)
    return {
        "taxonomy_version": TARGET_TAXONOMY_VERSION,
        "NEXT_ACTION_RANKER_READINESS": ranker,
        "ACTION_PARAMETER_MODEL_READINESS": parameter,
        "TIME_WINDOW_MODEL_READINESS": timing,
        "action_target_mapping": build_action_target_mapping(rows),
    }


def build_hierarchical_abstention(
    *, property_id_pseudo: str, observation_cutoff_utc, feature_row_id: str,
    feature_version: str = "next_action_features_v1", reason: str = "MODEL_NOT_READY",
) -> HierarchicalNextActionPredictionV1:
    generated = datetime.now(timezone.utc)
    return HierarchicalNextActionPredictionV1(
        property_id_pseudo=property_id_pseudo,
        prediction_id=stable_id("hierarchical_next_action_v1", property_id_pseudo, feature_row_id),
        observation_cutoff_utc=observation_cutoff_utc,
        prediction_decision=PredictionDecision.ABSTAIN,
        model_versions={}, feature_version=feature_version,
        target_taxonomy_version=TARGET_TAXONOMY_VERSION,
        generated_at=generated, abstention_reason=reason,
    )


def compose_hierarchical_prediction(
    *, property_id_pseudo: str, row: Mapping[str, object], action: PredictedAction | None,
    parameter: ParameterPrediction | None = None, timing: TimingPrediction | None = None,
    decision: PredictionDecision = PredictionDecision.PREDICT,
    model_versions: dict[str, str] | None = None, abstention_reason: str | None = None,
) -> HierarchicalNextActionPredictionV1:
    """Validate the independent outputs at the Spring-facing boundary."""
    if row.get("property_id_pseudo") != property_id_pseudo:
        raise ValueError("PROPERTY_SCOPE_MISMATCH")
    return HierarchicalNextActionPredictionV1(
        property_id_pseudo=property_id_pseudo,
        prediction_id=stable_id("hierarchical_next_action_v1", property_id_pseudo, row.get("feature_row_id")),
        observation_cutoff_utc=row["observation_cutoff_utc"],
        action_prediction=action, parameter_prediction=parameter, timing_prediction=timing,
        prediction_decision=decision, model_versions=model_versions or {},
        feature_version="next_action_features_v1", target_taxonomy_version=TARGET_TAXONOMY_VERSION,
        generated_at=datetime.now(timezone.utc), abstention_reason=abstention_reason,
    )
