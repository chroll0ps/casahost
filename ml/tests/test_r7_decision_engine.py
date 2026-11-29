from __future__ import annotations

from datetime import datetime, timezone

import pytest

from casahost_ml.decision.engine import (
    DecisionContext,
    DecisionEngineError,
    DecisionInput,
    DecisionOutcome,
    DecisionType,
    PersonalizedDecisionEngineV1,
    semantic_fingerprint,
)
from casahost_ml.models.contracts import NextActionPredictionV1, PredictedAction, PredictionDecision


PROPERTY = "property-a"


def prediction(*, score: float = 0.92, action: str = "OFF", property_id: str = PROPERTY) -> NextActionPredictionV1:
    return NextActionPredictionV1(
        property_id_pseudo=property_id, prediction_id="prediction-1",
        observation_cutoff_utc=datetime(2026, 9, 16, 18, 0, tzinfo=timezone.utc),
        predicted_action=PredictedAction(
            device_id_pseudo="device-light", device_type="LIGHT", capability="TURN_OFF",
            normalized_action=action, normalized_value=None,
        ), class_rank=1, model_score=score, prediction_decision=PredictionDecision.PREDICT,
        model_version="next_action_ranker_v1", feature_version="next_action_features_v1",
        generated_at=datetime(2026, 9, 16, 18, 0, tzinfo=timezone.utc),
    )


def prediction_input(value: NextActionPredictionV1, *, status: str = "VALIDATED") -> DecisionInput:
    return DecisionInput(
        property_id_pseudo=PROPERTY, decision_type=DecisionType.NEXT_ACTION_INSIGHT,
        intelligence=value, source_type="XGBOOST_ACTION_RANKER", source_model_family="NEXT_ACTION",
        source_model_version=value.model_version, source_component_status=status,
        source_feature_version=value.feature_version, evidence_quality="OFFLINE_VALIDATED",
    )


def schedule_input(*, status: str = "BASELINE_ELIGIBLE", property_id: str = PROPERTY) -> DecisionInput:
    return DecisionInput(
        property_id_pseudo=property_id, decision_type=DecisionType.SCHEDULE_OPPORTUNITY,
        intelligence={
            "candidate_id": "candidate-1", "property_id_pseudo": property_id,
            "device_id_pseudo": "device-light", "room_id_pseudo": "room-bedroom",
            "capability": "TURN_OFF", "normalized_action": "OFF", "normalized_value": None,
            "representative_local_time": "23:00", "routine_strength": 0.9,
            "prediction_decision": "RECOMMEND", "feature_version": "schedule_opportunity_features_v1",
            "target_version": "routine_persistence_v1",
            "explanation_factors": {"observed_on_n_days": 8},
        }, source_type="DETERMINISTIC_SCHEDULE_BASELINE",
        source_model_family="SCHEDULE_OPPORTUNITY", source_model_version="deterministic_schedule_baseline_v1",
        source_component_status=status, source_feature_version="schedule_opportunity_features_v1",
        evidence_quality="OFFLINE_BASELINE", deterministic=True,
    )


def test_validated_prediction_surfaces_and_timing_failure_is_ignored() -> None:
    result = PersonalizedDecisionEngineV1().evaluate(
        prediction_input(prediction()),
        DecisionContext(property_id_pseudo=PROPERTY, timing_component_status="FAILED_VALIDATION"),
    )
    assert result.decision is DecisionOutcome.SURFACE
    assert any(item.get("reason") == "FAILED_TIMING_MODEL_NOT_USED" for item in result.audit_trace)


def test_low_confidence_and_not_ready_abstain() -> None:
    engine = PersonalizedDecisionEngineV1()
    low = engine.evaluate(prediction_input(prediction(score=0.3)), DecisionContext(property_id_pseudo=PROPERTY))
    not_ready = engine.evaluate(prediction_input(prediction(), status="DATA_NOT_READY"), DecisionContext(property_id_pseudo=PROPERTY))
    assert low.decision is DecisionOutcome.ABSTAIN
    assert low.abstention_reason == "LOW_CONFIDENCE"
    assert not_ready.abstention_reason == "MODEL_NOT_READY"


def test_parameter_required_abstains_without_parameter() -> None:
    value = prediction().model_copy(update={
        "predicted_action": PredictedAction(device_id_pseudo="device-ac", device_type="AC",
                                              capability="SET_TEMPERATURE", normalized_action="SET_TEMPERATURE",
                                              normalized_value=None),
    })
    result = PersonalizedDecisionEngineV1().evaluate(
        prediction_input(value), DecisionContext(property_id_pseudo=PROPERTY, parameter_available=False),
    )
    assert result.decision is DecisionOutcome.ABSTAIN
    assert result.abstention_reason == "PARAMETER_MODEL_NOT_READY"


def test_recommendation_baseline_and_policy_suppression() -> None:
    engine = PersonalizedDecisionEngineV1()
    valid = engine.evaluate(schedule_input(), DecisionContext(property_id_pseudo=PROPERTY))
    existing = engine.evaluate(schedule_input(), DecisionContext(property_id_pseudo=PROPERTY, equivalent_schedule_exists=True))
    duplicate = engine.evaluate(schedule_input(), DecisionContext(property_id_pseudo=PROPERTY, equivalent_recommendation_exists=True))
    cooldown = engine.evaluate(schedule_input(), DecisionContext(property_id_pseudo=PROPERTY, cooldown_active=True))
    assert valid.decision is DecisionOutcome.SURFACE
    assert existing.suppression_reason == "EXISTING_SCHEDULE"
    assert duplicate.suppression_reason == "DUPLICATE_RECOMMENDATION"
    assert cooldown.suppression_reason == "COOLDOWN_ACTIVE"


def test_dismissed_feedback_is_respected_but_ignored_is_not_negative() -> None:
    engine = PersonalizedDecisionEngineV1()
    dismissed = engine.evaluate(schedule_input(), DecisionContext(property_id_pseudo=PROPERTY, feedback_status="DISMISSED"))
    ignored = engine.evaluate(schedule_input(), DecisionContext(property_id_pseudo=PROPERTY, feedback_status="IGNORED"))
    assert dismissed.decision is DecisionOutcome.SUPPRESS
    assert dismissed.suppression_reason == "RECENTLY_DISMISSED"
    assert ignored.decision is DecisionOutcome.SURFACE
    assert any(item.get("semantics") == "NOT_NEGATIVE" for item in ignored.audit_trace)


def test_safety_restricted_and_unsupported_capabilities_fail_closed() -> None:
    engine = PersonalizedDecisionEngineV1()
    locked = prediction().model_copy(update={
        "predicted_action": PredictedAction(device_id_pseudo="lock", device_type="LOCK",
                                              capability="UNLOCK", normalized_action="UNLOCKED"),
    })
    safety = engine.evaluate(prediction_input(locked), DecisionContext(property_id_pseudo=PROPERTY))
    unsupported = engine.evaluate(prediction_input(prediction().model_copy(update={
        "predicted_action": PredictedAction(device_id_pseudo="x", device_type="X", capability="UNKNOWN",
                                              normalized_action="UNKNOWN"),
    })), DecisionContext(property_id_pseudo=PROPERTY))
    assert safety.decision is DecisionOutcome.SUPPRESS
    assert safety.suppression_reason == "SAFETY_RESTRICTED_CAPABILITY"
    assert unsupported.abstention_reason == "UNSUPPORTED_CAPABILITY"


def test_identity_is_stable_and_mixed_properties_fail_closed() -> None:
    engine = PersonalizedDecisionEngineV1()
    first = engine.evaluate(schedule_input(), DecisionContext(property_id_pseudo=PROPERTY))
    second = engine.evaluate(schedule_input(), DecisionContext(property_id_pseudo=PROPERTY))
    assert first.decision_id == second.decision_id
    assert first.semantic_fingerprint == semantic_fingerprint(
        property_id_pseudo=PROPERTY, decision_type=DecisionType.SCHEDULE_OPPORTUNITY,
        device_id_pseudo="device-light", capability="TURN_OFF", normalized_action="OFF",
        normalized_value=None, suggested_local_time="23:00",
    )
    with pytest.raises(DecisionEngineError, match="PROPERTY_SCOPE_MISMATCH"):
        engine.evaluate_batch([schedule_input(property_id="property-b")], DecisionContext(property_id_pseudo=PROPERTY))


def test_duplicate_batch_is_suppressed_deterministically() -> None:
    engine = PersonalizedDecisionEngineV1()
    results = engine.evaluate_batch([schedule_input(), schedule_input()], DecisionContext(property_id_pseudo=PROPERTY))
    assert sum(item.decision is DecisionOutcome.SURFACE for item in results) == 1
    assert sum(item.suppression_reason == "DUPLICATE_RECOMMENDATION" for item in results) == 1

