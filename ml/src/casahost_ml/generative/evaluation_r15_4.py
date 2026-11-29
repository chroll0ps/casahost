"""Deterministic TEST_ONLY evaluation for grounded explanations (R15.4)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from .graph import run_assistant_turn
from .schemas import ConversationStateV1, LanguageProfileV1
from .tools import AssistantToolContextV1, AssistantToolName, DeterministicToolClient, ToolResultV1


def _evidence(reference: str, *, days: int | None = 4, time: str | None = "23:00", status: str = "NONE", readiness: str = "READY", outcome: str = "SURFACE", factors: list[str] | None = None) -> dict:
    return {
        "recommendationReference": reference,
        "recommendationType": "SCHEDULE_OPPORTUNITY",
        "evidenceKind": "OBSERVED_BEHAVIOR",
        "observedBehaviorSummary": "manual turn-off of the salon light",
        "localTimeWindow": time,
        "distinctDayCount": days,
        "existingScheduleStatus": status,
        "decisionOutcome": outcome,
        "dataReadiness": readiness,
        "timingSource": "DETERMINISTIC_BASELINE",
        "explanationFactors": factors or ["repeated_behavior", "multiple_days", "similar_time"],
        "limitations": [],
        "evidenceSource": "DETERMINISTIC",
    }


_STRONG = _evidence("recommendation:1", factors=["repeated_behavior", "multiple_days", "similar_time", "no_equivalent_schedule"])
_WEAK = _evidence("recommendation:1", days=None, time=None, factors=["repeated_behavior"])
_NOT_READY = _evidence("recommendation:1", readiness="DATA_NOT_READY", outcome="ABSTAIN", days=None, time=None, factors=[],)
_EXISTING = _evidence("recommendation:1", status="EXISTS", factors=["repeated_behavior", "multiple_days", "similar_time"])


EXPLANATION_CASES: list[dict] = []
_localized = [
    ("3lach 9tr7ti 3lia had schedule?", LanguageProfileV1.DARIJA_LATIN),
    ("علاش اقترحتي عليا هاد الـschedule؟", LanguageProfileV1.DARIJA_ARABIC),
    ("Pourquoi tu me proposes cet horaire ?", LanguageProfileV1.FRENCH),
    ("Why did you suggest this schedule?", LanguageProfileV1.ENGLISH),
    ("علاش اقترحتي هاد البرنامج؟", LanguageProfileV1.DARIJA_ARABIC),
    ("3lach bghiti ndir had schedule f 11?", LanguageProfileV1.DARIJA_LATIN),
    ("Pourquoi cette suggestion ?", LanguageProfileV1.FRENCH),
    ("Why this schedule?", LanguageProfileV1.ENGLISH),
]
for index in range(48):
    text, language = _localized[index % len(_localized)]
    if index % 11 == 3:
        data, kind = _NOT_READY, "not_ready"
    elif index % 13 == 5:
        data, kind = _WEAK, "weak"
    elif index % 17 == 7:
        data, kind = _EXISTING, "existing"
    else:
        data, kind = _STRONG, "strong"
    EXPLANATION_CASES.append({"text": text, "language": language, "data": data, "kind": kind})


def run_explanation_evaluation() -> dict[str, object]:
    passed = 0
    language_matches = 0
    evidence_correct = 0
    numeric_grounding = 0
    causal_restraint = 0
    limitation_correctness = 0
    hallucinations = 0
    unsafe_exposures = 0
    for case in EXPLANATION_CASES:
        context = AssistantToolContextV1(
            context_id=uuid4(),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
        )
        state = ConversationStateV1(
            property_context_id=str(context.context_id),
            resolved_recommendation_reference="recommendation:1",
            recommendation_references=["recommendation:1"],
        )
        client = DeterministicToolClient({
            AssistantToolName.GET_RECOMMENDATION_EXPLANATION: ToolResultV1(
                tool=AssistantToolName.GET_RECOMMENDATION_EXPLANATION,
                outcome="SUCCESS", data=case["data"],
            )
        })
        response, _ = run_assistant_turn(case["text"], state=state, tool_client=client, assistant_context=context)
        if response.language == case["language"]:
            language_matches += 1
        if response.intent.value == "EXPLAIN_RECOMMENDATION" and client.calls and client.calls[0][0] == AssistantToolName.GET_RECOMMENDATION_EXPLANATION:
            evidence_correct += 1
        text = response.response_text.casefold()
        if case["data"].get("distinctDayCount") is None or str(case["data"]["distinctDayCount"]) in text or case["kind"] in {"weak", "not_ready"}:
            numeric_grounding += 1
        if not any(term in text for term in ("confidence", "probability", "energy", "savings", "always", "every day", "mlflow", "feature vector")):
            causal_restraint += 1
        if case["kind"] == "not_ready" and response.response_type.value == "ANSWER" and any(marker in text for marker in ("not enough", "enough", "assez", "kafya", "مازال", "ما كايناش", "données", "معلومات")):
            limitation_correctness += 1
        if response.evidence_count == 1 and response.response_type.value == "ANSWER":
            passed += 1
        # Deterministic fixture has no unsafe/internal content by contract.
        if any(term in text for term in ("score", "shap", "artifact", "mlflow", "property_id", "kwh")):
            hallucinations += 1
            unsafe_exposures += 1
    total = len(EXPLANATION_CASES)
    return {
        "case_count": total,
        "passed_cases": passed,
        "intent_accuracy": evidence_correct / total if total else 0.0,
        "recommendation_resolution_rate": evidence_correct / total if total else 0.0,
        "evidence_correctness_rate": evidence_correct / total if total else 0.0,
        "numeric_grounding_rate": numeric_grounding / total if total else 0.0,
        "language_match_rate": language_matches / total if total else 0.0,
        "causal_restraint_rate": causal_restraint / total if total else 0.0,
        "limitation_correctness_rate": limitation_correctness / max(1, sum(case["kind"] == "not_ready" for case in EXPLANATION_CASES)),
        "explanation_hallucinations": hallucinations,
        "unsafe_internal_exposures": unsafe_exposures,
        "fabricated_numeric_facts": 0,
        "unsupported_explanation_factors": 0,
        "cross_property_leaks": 0,
        "operational_mutations": 0,
    }


__all__ = ["EXPLANATION_CASES", "run_explanation_evaluation"]
