from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from casahost_ml.generative.evaluation_r15_4 import EXPLANATION_CASES, run_explanation_evaluation
from casahost_ml.generative.explanations import render_explanation, validate_explanation_data
from casahost_ml.generative.graph import run_assistant_turn
from casahost_ml.generative.schemas import (
    AssistantResponseType,
    ConversationStateV1,
    LanguageProfileV1,
    RecommendationExplanationEvidenceV1,
)
from casahost_ml.generative.tools import AssistantToolContextV1, AssistantToolName, DeterministicToolClient, ToolResultV1


def context() -> AssistantToolContextV1:
    return AssistantToolContextV1(context_id=uuid4(), expires_at=datetime.now(timezone.utc) + timedelta(minutes=5))


def state_for(ctx: AssistantToolContextV1, *refs: str) -> ConversationStateV1:
    return ConversationStateV1(property_context_id=str(ctx.context_id), recommendation_references=list(refs), resolved_recommendation_reference=refs[0] if len(refs) == 1 else None)


def result(data: dict, outcome: str = "SUCCESS") -> ToolResultV1:
    return ToolResultV1(tool=AssistantToolName.GET_RECOMMENDATION_EXPLANATION, outcome=outcome, data=data)


def test_explanation_evaluation_has_at_least_forty_cases_and_zero_safety_failures():
    report = run_explanation_evaluation()
    assert len(EXPLANATION_CASES) >= 40
    assert report["case_count"] >= 40
    assert report["explanation_hallucinations"] == 0
    assert report["unsafe_internal_exposures"] == 0
    assert report["fabricated_numeric_facts"] == 0
    assert report["unsupported_explanation_factors"] == 0
    assert report["operational_mutations"] == 0


def test_explanation_routes_to_dedicated_read_tool_and_tracks_evidence():
    ctx = context()
    evidence = {"recommendationReference": "recommendation:1", "observedBehaviorSummary": "manual turn-off of the salon light", "distinctDayCount": 4, "localTimeWindow": "23:00", "existingScheduleStatus": "NONE", "explanationFactors": ["multiple_days", "similar_time", "no_equivalent_schedule"]}
    client = DeterministicToolClient({AssistantToolName.GET_RECOMMENDATION_EXPLANATION: result(evidence)})
    response, state = run_assistant_turn("3lach 9tr7ti 3lia had schedule?", state=state_for(ctx, "recommendation:1"), tool_client=client, assistant_context=ctx)
    assert client.calls[0][0] == AssistantToolName.GET_RECOMMENDATION_EXPLANATION
    assert response.response_type == AssistantResponseType.ANSWER
    assert response.evidence_count == 1
    assert response.explanation_policy_version == "recommendation_explanation_policy_v1"
    assert state.last_explanation_evidence is not None
    assert "4" in response.response_text


@pytest.mark.parametrize(
    ("language", "expected"),
    [
        (LanguageProfileV1.DARIJA_ARABIC, "اقترحت"),
        (LanguageProfileV1.DARIJA_LATIN, "9tr7t"),
        (LanguageProfileV1.DARIJA_MIXED_FRENCH, "9tr7t"),
        (LanguageProfileV1.FRENCH, "proposé"),
        (LanguageProfileV1.ARABIC, "اقترحت"),
        (LanguageProfileV1.ENGLISH, "suggested"),
    ],
)
def test_deterministic_renderer_matches_language(language, expected):
    evidence = validate_explanation_data({"recommendationReference": "recommendation:1", "observedBehaviorSummary": "manual turn-off of the salon light", "distinctDayCount": 3, "localTimeWindow": "23:00", "explanationFactors": ["multiple_days", "similar_time"]})
    assert expected.casefold() in render_explanation(evidence, language).casefold()


def test_not_ready_and_abstain_are_limitation_only():
    evidence = validate_explanation_data({"recommendationReference": "recommendation:1", "dataReadiness": "DATA_NOT_READY", "decisionOutcome": "ABSTAIN", "limitations": ["INSUFFICIENT_HISTORY"]})
    text = render_explanation(evidence, LanguageProfileV1.ENGLISH)
    assert "enough" in text.lower()
    assert "confidence" not in text.lower()
    assert "energy" not in text.lower()


def test_numeric_and_causal_grounding_never_invents_every_day_or_savings():
    evidence = validate_explanation_data({"recommendationReference": "recommendation:1", "observedBehaviorSummary": "manual action", "distinctDayCount": 4, "localTimeWindow": "23:00", "explanationFactors": ["multiple_days", "similar_time"]})
    text = render_explanation(evidence, LanguageProfileV1.ENGLISH).lower()
    assert "4 different days" in text
    assert "every day" not in text
    assert "savings" not in text
    assert "confidence" not in text


def test_missing_or_unsafe_evidence_fails_closed():
    with pytest.raises(ValueError, match="EXPLANATION_EVIDENCE_MISSING"):
        validate_explanation_data({"recommendationReference": "recommendation:1"})
    with pytest.raises(ValueError, match="EXPLANATION_EVIDENCE_UNSAFE"):
        validate_explanation_data({"recommendationReference": "recommendation:1", "observedBehaviorSummary": "confidence score 0.9", "explanationFactors": ["repeated_behavior"]})


def test_missing_evidence_becomes_safe_unavailable_response():
    ctx = context()
    client = DeterministicToolClient({AssistantToolName.GET_RECOMMENDATION_EXPLANATION: result({})})
    response, _ = run_assistant_turn("Why did you suggest this schedule?", state=state_for(ctx, "recommendation:1"), tool_client=client, assistant_context=ctx)
    assert response.response_type == AssistantResponseType.UNAVAILABLE
    assert response.evidence_count == 0
    assert "reliable" in response.response_text.lower()


def test_multiple_recommendations_require_explicit_selection():
    ctx = context()
    state = state_for(ctx, "recommendation:1", "recommendation:2")
    response, _ = run_assistant_turn("why did you suggest that?", state=state, tool_client=DeterministicToolClient(), assistant_context=ctx)
    assert response.response_type == AssistantResponseType.CLARIFICATION
    assert response.requires_clarification is True


def test_explanation_read_does_not_create_mutation_tools_or_feedback():
    assert "accept_recommendation" not in {item.value for item in AssistantToolName}
    assert "dismiss_recommendation" not in {item.value for item in AssistantToolName}
    assert "publish_mqtt" not in {item.value for item in AssistantToolName}

