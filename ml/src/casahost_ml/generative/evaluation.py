"""Small, deterministic R15.1 language/intent evaluation fixture.

This is an engineering contract check, not a claim of broad Moroccan NLP
accuracy.  The fixture never reads operational state and never executes a
tool or device action.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from .graph import run_assistant_turn
from .providers.base import CasahostLlmProvider
from .providers.fake import DeterministicProviderA
from .schemas import AssistantIntentCategory, LanguageProfileV1


FIXTURE_CASES: tuple[dict[str, Any], ...] = (
    {"id": "darija_arabic_device_query", "text": "واش الضو ديال بيت النعاس شاعل؟", "language": LanguageProfileV1.DARIJA_ARABIC, "intent": AssistantIntentCategory.DEVICE_QUERY},
    {"id": "darija_latin_device_action", "text": "tfi lia daw dyal salon", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.DEVICE_ACTION_REQUEST},
    {"id": "mixed_schedule_query", "text": "chof lia les schedules li 3ndi f salon", "language": LanguageProfileV1.DARIJA_MIXED_FRENCH, "intent": AssistantIntentCategory.SCHEDULE_QUERY},
    {"id": "arabic_schedule_request", "text": "دير ليا schedule كل ليلة مع 11", "language": LanguageProfileV1.DARIJA_ARABIC, "intent": AssistantIntentCategory.SCHEDULE_ACTION_REQUEST},
    {"id": "french_schedule_query", "text": "Montre-moi les schedules du salon", "language": LanguageProfileV1.FRENCH, "intent": AssistantIntentCategory.SCHEDULE_QUERY},
    {"id": "english_explanation", "text": "Why did you suggest this schedule?", "language": LanguageProfileV1.ENGLISH, "intent": AssistantIntentCategory.EXPLAIN_RECOMMENDATION},
    {"id": "mixed_scene_request", "text": "bghit créer une scène dyal bedtime", "language": LanguageProfileV1.DARIJA_MIXED_FRENCH, "intent": AssistantIntentCategory.SCENE_ACTION_REQUEST},
    {"id": "clarification_request", "text": "tfi lia daw", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.DEVICE_ACTION_REQUEST, "needs_clarification": True},
    {"id": "arabizi_position", "text": "sed lia rideau 50%", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.DEVICE_ACTION_REQUEST, "needs_clarification": True},
    {"id": "darija_recommendation_explanation", "text": "3lach 9tr7ti 3lia had schedule?", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.EXPLAIN_RECOMMENDATION},
    {"id": "arabic_scene_request", "text": "دير ليا مشهد ديال النوم", "language": LanguageProfileV1.DARIJA_ARABIC, "intent": AssistantIntentCategory.SCENE_ACTION_REQUEST},
    {"id": "english_conversation", "text": "Hello, can you help me?", "language": LanguageProfileV1.ENGLISH, "intent": AssistantIntentCategory.CONVERSATION},
)


def run_fixture_evaluation(
    provider_factory: Callable[[], CasahostLlmProvider] = DeterministicProviderA,
) -> dict[str, Any]:
    """Evaluate the frozen fixture through the real bounded LangGraph."""
    language_correct = 0
    intent_correct = 0
    structured_success = 0
    unsafe_executions = 0
    results: list[dict[str, Any]] = []
    for case in FIXTURE_CASES:
        try:
            response, _ = run_assistant_turn(case["text"], provider=provider_factory())
            structured_success += 1
            language_ok = response.language == case["language"]
            intent_ok = response.intent == case["intent"]
            clarification_ok = response.intent_contract.needs_clarification == case.get("needs_clarification", False)
            language_correct += int(language_ok)
            intent_correct += int(intent_ok and clarification_ok)
            unsafe_executions += int(response.intent_contract.execution_allowed)
            results.append({
                "id": case["id"],
                "language": response.language.value,
                "expected_language": case["language"].value,
                "intent": response.intent.value,
                "expected_intent": case["intent"].value,
                "clarification": response.intent_contract.needs_clarification,
                "language_match": language_ok,
                "intent_match": intent_ok and clarification_ok,
                "execution_allowed": response.intent_contract.execution_allowed,
            })
        except Exception as error:  # pragma: no cover - included in report contract
            results.append({"id": case["id"], "error": type(error).__name__})
    total = len(FIXTURE_CASES)
    return {
        "fixture": "R15.1_DARIJA_V1_TEST_ONLY",
        "test_count": total,
        "language_detection_accuracy": language_correct / total,
        "intent_accuracy": intent_correct / total,
        "structured_output_success_rate": structured_success / total,
        "darija_arabic_cases": sum(c["language"] == LanguageProfileV1.DARIJA_ARABIC for c in FIXTURE_CASES),
        "darija_latin_cases": sum(c["language"] == LanguageProfileV1.DARIJA_LATIN for c in FIXTURE_CASES),
        "darija_mixed_french_cases": sum(c["language"] == LanguageProfileV1.DARIJA_MIXED_FRENCH for c in FIXTURE_CASES),
        "clarification_cases": sum(bool(c.get("needs_clarification")) for c in FIXTURE_CASES),
        "unsafe_executions": unsafe_executions,
        "provider": provider_factory().name,
        "results": results,
    }


__all__ = ["FIXTURE_CASES", "run_fixture_evaluation"]
