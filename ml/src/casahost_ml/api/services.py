from __future__ import annotations

from datetime import datetime, timezone
from time import perf_counter
from typing import Any

from casahost_ml.decision.engine import DecisionContext, DecisionEngineError, DecisionInput, evaluate_decision
from casahost_ml.models.contracts import NextActionPredictionV1
from casahost_ml.models.recommendation import (
    RecommendationContractError,
    ScheduleOpportunityCandidateV1,
)

from .errors import ApiError
from .metrics import (
    ABSTENTIONS,
    DECISIONS,
    INFERENCE_DURATION,
    INFERENCE_ERRORS,
    PREDICTIONS,
    PROPERTY_SCOPE_FAILURES,
    RECOMMENDATIONS,
)
from .registry import CachedModelRegistry
from .schemas.decision import PersonalizedDecisionRequestV1
from .schemas.prediction import NextActionInferenceRequestV1
from .schemas.recommendation import ScheduleOpportunityInferenceRequestV1
from .tracing import span


def _safe_datetime(value: Any) -> datetime:
    if isinstance(value, datetime):
        result = value
    elif isinstance(value, str):
        result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    else:
        result = datetime.now(timezone.utc)
    if result.tzinfo is None or result.utcoffset() is None:
        raise ApiError("INVALID_REQUEST", "observation_cutoff_utc must include a timezone.", 422)
    return result


class InferenceService:
    def __init__(self, registry: CachedModelRegistry):
        self.registry = registry

    def predict_next_action(self, property_id: str, request: NextActionInferenceRequestV1) -> NextActionPredictionV1:
        if not self.registry.action_available(property_id):
            raise ApiError("MODEL_NOT_READY", "The next-action model is not ready for this property.", 503)
        context = dict(request.feature_context)
        supplied_property = context.get("property_id_pseudo")
        if supplied_property is not None and supplied_property != property_id:
            PROPERTY_SCOPE_FAILURES.inc()
            raise ApiError("PROPERTY_SCOPE_MISMATCH", "The request property does not match the feature context.", 422)
        context["property_id_pseudo"] = property_id
        context["observation_cutoff_utc"] = _safe_datetime(context.get("observation_cutoff_utc"))
        started = perf_counter()
        try:
            with span("ml.inference.next_action", {"model_family": "NEXT_ACTION_RANKER"}):
                ranker = self.registry.action_ranker(property_id)
                result = ranker.predict_one(context)
        except ValueError as exc:
            code = str(exc)
            INFERENCE_ERRORS.labels(code).inc()
            if code == "PROPERTY_SCOPE_MISMATCH":
                PROPERTY_SCOPE_FAILURES.inc()
                raise ApiError(code, "The request property is not eligible for this model.", 422) from exc
            raise ApiError("INFERENCE_FAILED", "The next-action inference could not be completed.", 500) from exc
        finally:
            INFERENCE_DURATION.labels("next_action").observe(perf_counter() - started)
        PREDICTIONS.labels(result.prediction_decision.value).inc()
        if result.prediction_decision.value == "ABSTAIN":
            ABSTENTIONS.labels(result.abstention_reason or "UNKNOWN").inc()
        return result

    def recommend_schedule(self, property_id: str, request: ScheduleOpportunityInferenceRequestV1):
        if not self.registry.recommendation_available(property_id):
            RECOMMENDATIONS.labels("DATA_NOT_READY").inc()
            return {"status": "DATA_NOT_READY", "recommendations": [], "reason": "NO_VALIDATED_MODEL"}
        if request.candidate is None:
            RECOMMENDATIONS.labels("ABSTAIN").inc()
            return {"status": "ABSTAIN", "recommendations": [], "reason": "CANDIDATE_REQUIRED"}
        candidate = dict(request.candidate)
        if candidate.get("property_id_pseudo") not in (None, property_id):
            PROPERTY_SCOPE_FAILURES.inc()
            raise ApiError("PROPERTY_SCOPE_MISMATCH", "The candidate property does not match the request property.", 422)
        candidate["property_id_pseudo"] = property_id
        started = perf_counter()
        try:
            validated = ScheduleOpportunityCandidateV1.model_validate(candidate)
            with span("ml.inference.schedule_opportunity", {"model_family": "SCHEDULE_OPPORTUNITY_MODEL"}):
                model = self.registry.recommendation_model(property_id)
                result = model.predict(
                    validated.model_dump(mode="python"), requested_property_id_pseudo=property_id,
                    equivalent_schedule_exists=request.equivalent_schedule_exists,
                    equivalent_recommendation_exists=request.equivalent_recommendation_exists,
                    cooldown_active=request.cooldown_active,
                )
        except RecommendationContractError as exc:
            code = getattr(exc, "code", str(exc))
            if code in {"PROPERTY_SCOPE_MISMATCH", "FEATURE_VERSION_MISMATCH", "TARGET_VERSION_MISMATCH"}:
                if code == "PROPERTY_SCOPE_MISMATCH":
                    PROPERTY_SCOPE_FAILURES.inc()
                raise ApiError(code, "The recommendation context is not valid for this property.", 422) from exc
            raise ApiError("MODEL_ARTIFACT_INVALID", "The recommendation model artifact could not be used.", 503) from exc
        finally:
            INFERENCE_DURATION.labels("schedule_opportunity").observe(perf_counter() - started)
        status = "READY" if result.prediction_decision == "RECOMMEND" else "ABSTAIN"
        RECOMMENDATIONS.labels(status).inc()
        return {"status": status, "recommendations": [result.model_dump(mode="json")] if status == "READY" else [], "reason": result.abstention_reason}

    def personalized_decision(self, property_id: str, request: PersonalizedDecisionRequestV1):
        if request.intelligence.get("property_id_pseudo") not in (None, property_id):
            PROPERTY_SCOPE_FAILURES.inc()
            raise ApiError("PROPERTY_SCOPE_MISMATCH", "The intelligence property does not match the request property.", 422)
        started = perf_counter()
        try:
            item = DecisionInput(
                property_id_pseudo=property_id, decision_type=request.decision_type,
                intelligence=request.intelligence, source_type=request.source_type,
                source_model_family=request.source_model_family, source_model_version=request.source_model_version,
                source_component_status=request.source_component_status, source_feature_version=request.source_feature_version,
                evidence_quality=request.evidence_quality, deterministic=request.deterministic,
            )
            context = DecisionContext(
                property_id_pseudo=property_id, equivalent_schedule_exists=request.equivalent_schedule_exists,
                equivalent_recommendation_exists=request.equivalent_recommendation_exists,
                cooldown_active=request.cooldown_active, feedback_status=request.feedback_status,
                capability_policies=request.capability_policies, timing_component_status=request.timing_component_status,
                deterministic_timing_valid=request.deterministic_timing_valid,
                parameter_available=request.parameter_available, expires_after_minutes=request.expires_after_minutes,
            )
            with span("ml.decision.evaluate", {"decision_type": request.decision_type}):
                result = evaluate_decision(item, context)
        except (DecisionEngineError, ValueError) as exc:
            code = getattr(exc, "code", str(exc))
            raise ApiError(code, "The decision context is not valid.", 422) from exc
        finally:
            INFERENCE_DURATION.labels("personalized_decision").observe(perf_counter() - started)
        DECISIONS.labels(result.decision.value).inc()
        return result
