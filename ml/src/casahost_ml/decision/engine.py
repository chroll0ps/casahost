from __future__ import annotations

"""M10-R7 deterministic, property-scoped decision orchestration.

The engine only evaluates already-produced intelligence.  It does not train,
query operational systems, authorize Owners, or execute a home action.
"""

import hashlib
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import Any, Mapping, Sequence

from pydantic import BaseModel, ConfigDict, Field

from casahost_ml.features.contracts import SCHEDULE_FEATURE_VERSION, stable_id
from casahost_ml.models.contracts import NextActionPredictionV1, PredictionDecision
from casahost_ml.models.recommendation import (
    ScheduleOpportunityCandidateV1,
    ScheduleOpportunityPredictionV1,
)


DECISION_POLICY_VERSION = "personalized_decision_policy_v1"
DECISION_VERSION = "personalized_decision_v1"


class DecisionEngineError(ValueError):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


class DecisionType(str, Enum):
    NEXT_ACTION_INSIGHT = "NEXT_ACTION_INSIGHT"
    SCHEDULE_OPPORTUNITY = "SCHEDULE_OPPORTUNITY"


class DecisionOutcome(str, Enum):
    SURFACE = "SURFACE"
    SUPPRESS = "SUPPRESS"
    ABSTAIN = "ABSTAIN"


class CapabilityPolicy(str, Enum):
    SUPPORTED_FOR_INSIGHT = "SUPPORTED_FOR_INSIGHT"
    SUPPORTED_FOR_RECOMMENDATION = "SUPPORTED_FOR_RECOMMENDATION"
    REQUIRES_PARAMETER = "REQUIRES_PARAMETER"
    UNSUPPORTED = "UNSUPPORTED"
    SAFETY_RESTRICTED = "SAFETY_RESTRICTED"


class DecisionContext(BaseModel):
    """Product-policy context supplied by a later application boundary."""

    model_config = ConfigDict(extra="forbid")

    property_id_pseudo: str = Field(min_length=1)
    equivalent_schedule_exists: bool = False
    equivalent_recommendation_exists: bool = False
    cooldown_active: bool = False
    feedback_status: str | None = None
    capability_policies: dict[str, CapabilityPolicy] = Field(default_factory=dict)
    timing_component_status: str = "NOT_AVAILABLE"
    deterministic_timing_valid: bool = False
    parameter_available: bool = False
    expires_after_minutes: int | None = Field(default=None, ge=1)


class DecisionInput(BaseModel):
    """One already-produced intelligence item plus its source metadata."""

    model_config = ConfigDict(arbitrary_types_allowed=True, extra="forbid")

    property_id_pseudo: str = Field(min_length=1)
    decision_type: DecisionType
    intelligence: Any
    source_type: str = Field(min_length=1)
    source_model_family: str = Field(min_length=1)
    source_model_version: str = Field(min_length=1)
    source_component_status: str = Field(min_length=1)
    source_feature_version: str | None = None
    evidence_quality: str = "UNKNOWN"
    deterministic: bool = False


class PersonalizedDecisionV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision_id: str
    property_id_pseudo: str
    decision_type: DecisionType
    decision: DecisionOutcome
    source_intelligence: str
    source_model_family: str
    source_model_version: str
    source_component_status: str
    device_id_pseudo: str | None = None
    room_id_pseudo: str | None = None
    capability: str | None = None
    normalized_action: str | None = None
    normalized_value: str | None = None
    suggested_local_time: str | None = None
    confidence_class: str | None = None
    model_score: float | None = None
    explanation_factors: dict[str, Any] = Field(default_factory=dict)
    policy_outcomes: dict[str, Any] = Field(default_factory=dict)
    policy_version: str = DECISION_POLICY_VERSION
    feature_version: str | None = None
    target_version: str | None = None
    generated_at: datetime
    expires_at: datetime | None = None
    suppression_reason: str | None = None
    abstention_reason: str | None = None
    semantic_fingerprint: str
    audit_trace: list[dict[str, Any]] = Field(default_factory=list)


def _as_mapping(value: Any) -> Mapping[str, Any]:
    if isinstance(value, BaseModel):
        return value.model_dump(mode="python")
    if isinstance(value, Mapping):
        return value
    raise DecisionEngineError("INTELLIGENCE_CONTRACT_INVALID")


def _capability_policy(capability: str | None, context: DecisionContext, decision_type: DecisionType) -> CapabilityPolicy:
    if not capability:
        # An abstained prediction has no action to classify.  Let the
        # prediction's own abstention reason remain authoritative rather than
        # replacing it with an unrelated capability error.
        return CapabilityPolicy.SUPPORTED_FOR_INSIGHT if decision_type is DecisionType.NEXT_ACTION_INSIGHT else CapabilityPolicy.UNSUPPORTED
    if capability in context.capability_policies:
        return context.capability_policies[capability]
    if capability in {"LOCK", "UNLOCK"}:
        return CapabilityPolicy.SAFETY_RESTRICTED
    if capability in {"SET_BRIGHTNESS", "SET_TEMPERATURE", "SET_MODE", "SET_FAN_SPEED", "SET_POSITION"}:
        return CapabilityPolicy.REQUIRES_PARAMETER
    if decision_type is DecisionType.SCHEDULE_OPPORTUNITY:
        return CapabilityPolicy.SUPPORTED_FOR_RECOMMENDATION if capability in {
            "TURN_ON", "TURN_OFF", "OPEN", "CLOSE",
        } else CapabilityPolicy.UNSUPPORTED
    return CapabilityPolicy.SUPPORTED_FOR_INSIGHT if capability in {
        "TURN_ON", "TURN_OFF", "OPEN", "CLOSE", "SET_BRIGHTNESS",
        "SET_TEMPERATURE", "SET_MODE", "SET_FAN_SPEED", "SET_POSITION",
    } else CapabilityPolicy.UNSUPPORTED


def _confidence(score: float | None, *, threshold: float) -> str:
    if score is None:
        return "UNKNOWN"
    if score >= max(threshold, 0.80):
        return "HIGH"
    if score >= threshold:
        return "MEDIUM"
    return "LOW"


def semantic_fingerprint(*, property_id_pseudo: str, decision_type: DecisionType,
                         device_id_pseudo: str | None, capability: str | None,
                         normalized_action: str | None, normalized_value: str | None,
                         suggested_local_time: str | None) -> str:
    """Stable identity based on business semantics, never presentation text."""
    time_bucket = (suggested_local_time or "").strip()[:5]
    raw = "|".join(str(value or "") for value in (
        property_id_pseudo, decision_type.value, device_id_pseudo, capability,
        normalized_action, normalized_value, time_bucket,
    ))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]


def _identity(input_item: DecisionInput, context: DecisionContext) -> dict[str, Any]:
    value = _as_mapping(input_item.intelligence)
    if input_item.decision_type is DecisionType.NEXT_ACTION_INSIGHT:
        action = value.get("predicted_action") or {}
        if isinstance(action, BaseModel):
            action = action.model_dump(mode="python")
        return {
            "device_id_pseudo": action.get("device_id_pseudo"),
            "room_id_pseudo": value.get("room_id_pseudo"),
            "capability": action.get("capability"),
            "normalized_action": action.get("normalized_action"),
            "normalized_value": action.get("normalized_value"),
            "suggested_local_time": None,
        }
    return {
        "device_id_pseudo": value.get("device_id_pseudo"),
        "room_id_pseudo": value.get("room_id_pseudo"),
        "capability": value.get("capability"),
        "normalized_action": value.get("normalized_action"),
        "normalized_value": value.get("normalized_value"),
        "suggested_local_time": value.get("representative_local_time"),
    }


def evaluate_decision(input_item: DecisionInput, context: DecisionContext) -> PersonalizedDecisionV1:
    """Evaluate one candidate with a deterministic, auditable policy trace."""
    if input_item.property_id_pseudo != context.property_id_pseudo:
        raise DecisionEngineError("PROPERTY_SCOPE_MISMATCH")
    value = _as_mapping(input_item.intelligence)
    identity = _identity(input_item, context)
    fingerprint = semantic_fingerprint(property_id_pseudo=context.property_id_pseudo,
                                       decision_type=input_item.decision_type,
                                       device_id_pseudo=identity["device_id_pseudo"],
                                       capability=identity["capability"],
                                       normalized_action=identity["normalized_action"],
                                       normalized_value=identity["normalized_value"],
                                       suggested_local_time=identity["suggested_local_time"])
    decision_id = stable_id(DECISION_VERSION, DECISION_POLICY_VERSION, fingerprint)
    trace: list[dict[str, Any]] = []
    outcomes: dict[str, Any] = {}
    decision = DecisionOutcome.ABSTAIN
    suppression_reason = None
    abstention_reason = None
    score = value.get("model_score")
    feature_version = value.get("feature_version") or input_item.source_feature_version
    target_version = value.get("target_version")
    source_intelligence = "PREDICTION" if input_item.decision_type is DecisionType.NEXT_ACTION_INSIGHT else "RECOMMENDATION"
    threshold = 0.60 if input_item.decision_type is DecisionType.NEXT_ACTION_INSIGHT else 0.70

    def record(stage: str, result: str, **details: Any) -> None:
        trace.append({"stage": stage, "result": result, **details})

    record("PROPERTY_SCOPE", "PASS", property_id_pseudo=context.property_id_pseudo)
    if context.feedback_status == "IGNORED":
        record("OWNER_FEEDBACK", "PASS", status="IGNORED", semantics="NOT_NEGATIVE")
    if feature_version is not None and input_item.decision_type is DecisionType.SCHEDULE_OPPORTUNITY and feature_version != SCHEDULE_FEATURE_VERSION:
        abstention_reason = "FEATURE_VERSION_MISMATCH"
        record("FEATURE_VERSION", "FAIL", reason=abstention_reason)
    elif context.feedback_status == "DISMISSED" and (context.cooldown_active or input_item.decision_type is DecisionType.SCHEDULE_OPPORTUNITY):
        decision = DecisionOutcome.SUPPRESS
        suppression_reason = "COOLDOWN_ACTIVE" if context.cooldown_active else "RECENTLY_DISMISSED"
        record("OWNER_FEEDBACK", "SUPPRESS", status="DISMISSED", reason=suppression_reason)
    elif context.cooldown_active:
        decision = DecisionOutcome.SUPPRESS
        suppression_reason = "COOLDOWN_ACTIVE"
        record("COOLDOWN", "SUPPRESS", reason=suppression_reason)
    elif input_item.decision_type is DecisionType.SCHEDULE_OPPORTUNITY and context.equivalent_schedule_exists:
        decision = DecisionOutcome.SUPPRESS
        suppression_reason = "EXISTING_SCHEDULE"
        record("EXISTING_SCHEDULE", "SUPPRESS", reason=suppression_reason)
    elif context.equivalent_recommendation_exists:
        decision = DecisionOutcome.SUPPRESS
        suppression_reason = "DUPLICATE_RECOMMENDATION"
        record("DUPLICATE_RECOMMENDATION", "SUPPRESS", reason=suppression_reason)
    else:
        lifecycle = input_item.source_component_status
        allowed_lifecycle = {"VALIDATED", "BASELINE_ELIGIBLE"}
        if lifecycle not in allowed_lifecycle:
            abstention_reason = "MODEL_NOT_READY" if lifecycle in {"DATA_NOT_READY", "NOT_READY"} else "SOURCE_COMPONENT_NOT_ELIGIBLE"
            record("MODEL_LIFECYCLE", "ABSTAIN", status=lifecycle, reason=abstention_reason)
        elif input_item.decision_type is DecisionType.NEXT_ACTION_INSIGHT and input_item.source_type == "XGBOOST_TIME_ESTIMATOR":
            abstention_reason = "FAILED_TIMING_MODEL_NOT_USED"
            record("MODEL_LIFECYCLE", "ABSTAIN", status=lifecycle, reason=abstention_reason)
        elif input_item.decision_type is DecisionType.NEXT_ACTION_INSIGHT and input_item.source_feature_version not in {None, "next_action_features_v1"}:
            abstention_reason = "FEATURE_VERSION_MISMATCH"
            record("FEATURE_VERSION", "ABSTAIN", reason=abstention_reason)
        else:
            policy = _capability_policy(identity["capability"], context, input_item.decision_type)
            outcomes["capability_policy"] = policy.value
            record("CAPABILITY", "PASS" if policy in {CapabilityPolicy.SUPPORTED_FOR_INSIGHT, CapabilityPolicy.SUPPORTED_FOR_RECOMMENDATION} else "REVIEW", policy=policy.value)
            if input_item.decision_type is DecisionType.NEXT_ACTION_INSIGHT:
                if context.timing_component_status == "FAILED_VALIDATION":
                    record("TIMING_COMPONENT", "IGNORED", reason="FAILED_TIMING_MODEL_NOT_USED")
                elif context.deterministic_timing_valid:
                    record("TIMING_COMPONENT", "FALLBACK", source="DETERMINISTIC_TIME_BASELINE")
            if policy is CapabilityPolicy.SAFETY_RESTRICTED:
                decision = DecisionOutcome.SUPPRESS
                suppression_reason = "SAFETY_RESTRICTED_CAPABILITY"
                record("CAPABILITY", "SUPPRESS", reason=suppression_reason)
            elif policy is CapabilityPolicy.UNSUPPORTED:
                abstention_reason = "UNSUPPORTED_CAPABILITY"
                record("CAPABILITY", "ABSTAIN", reason=abstention_reason)
            elif policy is CapabilityPolicy.REQUIRES_PARAMETER and not context.parameter_available and input_item.decision_type is DecisionType.NEXT_ACTION_INSIGHT:
                abstention_reason = "PARAMETER_MODEL_NOT_READY"
                record("PARAMETER", "ABSTAIN", reason=abstention_reason)
            elif input_item.decision_type is DecisionType.NEXT_ACTION_INSIGHT:
                if value.get("prediction_decision") not in {PredictionDecision.PREDICT, PredictionDecision.PREDICT.value, "PREDICT"}:
                    abstention_reason = value.get("abstention_reason") or "PREDICTION_ABSTAINED"
                    record("PREDICTION_DECISION", "ABSTAIN", reason=abstention_reason)
                elif not isinstance(score, (int, float)) or float(score) < threshold:
                    abstention_reason = "LOW_CONFIDENCE"
                    record("CONFIDENCE", "ABSTAIN", score=score, threshold=threshold, reason=abstention_reason)
                else:
                    decision = DecisionOutcome.SURFACE
                    record("CONFIDENCE", "PASS", score=float(score), threshold=threshold)
            else:
                if input_item.source_type == "XGBOOST_SCHEDULE_MODEL" and input_item.source_component_status != "VALIDATED":
                    abstention_reason = "MODEL_NOT_READY"
                    record("RECOMMENDATION_MODEL", "ABSTAIN", reason=abstention_reason)
                elif input_item.source_type == "XGBOOST_SCHEDULE_MODEL" and value.get("prediction_decision") not in {"RECOMMEND", "RECOMMENDATION"}:
                    abstention_reason = value.get("abstention_reason") or "RECOMMENDATION_ABSTAINED"
                    record("RECOMMENDATION_DECISION", "ABSTAIN", reason=abstention_reason)
                else:
                    decision = DecisionOutcome.SURFACE
                    record("RECOMMENDATION", "PASS", source=input_item.source_type)

    outcomes.update({"source_type": input_item.source_type, "evidence_quality": input_item.evidence_quality,
                     "equivalent_schedule_exists": context.equivalent_schedule_exists,
                     "equivalent_recommendation_exists": context.equivalent_recommendation_exists,
                     "cooldown_active": context.cooldown_active})
    generated = datetime.now(timezone.utc)
    expires = generated + timedelta(minutes=context.expires_after_minutes) if context.expires_after_minutes else None
    confidence = _confidence(float(score) if isinstance(score, (int, float)) else None, threshold=threshold)
    return PersonalizedDecisionV1(
        decision_id=decision_id, property_id_pseudo=context.property_id_pseudo,
        decision_type=input_item.decision_type, decision=decision,
        source_intelligence=source_intelligence, source_model_family=input_item.source_model_family,
        source_model_version=input_item.source_model_version, source_component_status=input_item.source_component_status,
        device_id_pseudo=identity["device_id_pseudo"], room_id_pseudo=identity["room_id_pseudo"],
        capability=identity["capability"], normalized_action=identity["normalized_action"],
        normalized_value=identity["normalized_value"], suggested_local_time=identity["suggested_local_time"],
        confidence_class=confidence, model_score=float(score) if isinstance(score, (int, float)) else None,
        explanation_factors=dict(value.get("explanation_factors") or value.get("evidence") or {}),
        policy_outcomes=outcomes, policy_version=DECISION_POLICY_VERSION,
        feature_version=feature_version, target_version=target_version,
        generated_at=generated, expires_at=expires,
        suppression_reason=suppression_reason, abstention_reason=abstention_reason,
        semantic_fingerprint=fingerprint, audit_trace=trace,
    )


@dataclass
class PersonalizedDecisionEngineV1:
    """Thin deterministic facade for single and batch offline evaluation."""

    policy_version: str = DECISION_POLICY_VERSION

    def evaluate(self, input_item: DecisionInput, context: DecisionContext) -> PersonalizedDecisionV1:
        if self.policy_version != DECISION_POLICY_VERSION:
            raise DecisionEngineError("POLICY_VERSION_MISMATCH")
        return evaluate_decision(input_item, context)

    def evaluate_batch(self, inputs: Sequence[DecisionInput], context: DecisionContext) -> list[PersonalizedDecisionV1]:
        if any(item.property_id_pseudo != context.property_id_pseudo for item in inputs):
            raise DecisionEngineError("PROPERTY_SCOPE_MISMATCH")
        results = [self.evaluate(item, context) for item in inputs]
        # Stable semantic identity makes duplicate handling deterministic and
        # keeps prediction and recommendation families distinct.
        seen: set[str] = set()
        for result in sorted(results, key=lambda item: (item.decision_type.value, item.semantic_fingerprint, item.decision_id)):
            if result.semantic_fingerprint in seen and result.decision == DecisionOutcome.SURFACE:
                result.decision = DecisionOutcome.SUPPRESS
                result.suppression_reason = "DUPLICATE_RECOMMENDATION"
                result.audit_trace.append({"stage": "BATCH_DUPLICATE", "result": "SUPPRESS", "reason": result.suppression_reason})
            seen.add(result.semantic_fingerprint)
        return results
