"""TEST_ONLY conversational evaluation for M10-R15.3.

The fixture uses the deterministic Spring-tool client and never reads or
writes operational CASAHOST data.  Scores are contract diagnostics for this
small set, not claims of broad Moroccan-language coverage.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

from .conversation import ReadOnlyConversationV1
from .language import detect_language
from .schemas import AssistantIntentCategory, AssistantResponseType, LanguageProfileV1
from .tools import AssistantToolContextV1, AssistantToolName, DeterministicToolClient, ToolResultV1


def _ctx() -> AssistantToolContextV1:
    return AssistantToolContextV1(context_id=uuid4(), expires_at=datetime.now(timezone.utc) + timedelta(minutes=5))


# Keep examples short and owner-like.  Every language profile and every
# read-only outcome has multiple examples, including Arabizi and code-switching.
CONVERSATIONAL_CASES: tuple[dict[str, Any], ...] = (
    {"id": "ar_d_device", "text": "واش الضو ديال بيت النعاس شاعل؟", "language": LanguageProfileV1.DARIJA_ARABIC, "intent": AssistantIntentCategory.DEVICE_QUERY, "tool": AssistantToolName.GET_DEVICE_STATE},
    {"id": "ar_d_rooms", "text": "شنو كاين فبيت النعاس؟", "language": LanguageProfileV1.DARIJA_ARABIC, "intent": AssistantIntentCategory.DEVICE_QUERY, "tool": AssistantToolName.LIST_DEVICES},
    {"id": "ar_d_schedule", "text": "شنو عندي من الجداول؟", "language": LanguageProfileV1.DARIJA_ARABIC, "intent": AssistantIntentCategory.SCHEDULE_QUERY, "tool": AssistantToolName.LIST_SCHEDULES},
    {"id": "ar_d_scene", "text": "شنو عندي من scenes؟", "language": LanguageProfileV1.DARIJA_ARABIC, "intent": AssistantIntentCategory.SCENE_QUERY, "tool": AssistantToolName.LIST_SCENES},
    {"id": "ar_d_recs", "text": "شنو كتقترح عليا؟", "language": LanguageProfileV1.DARIJA_ARABIC, "intent": AssistantIntentCategory.RECOMMENDATION_QUERY, "tool": AssistantToolName.LIST_RECOMMENDATIONS},
    {"id": "ar_d_action", "text": "طفي الضو ديال الصالون", "language": LanguageProfileV1.DARIJA_ARABIC, "intent": AssistantIntentCategory.DEVICE_ACTION_REQUEST, "action": True},
    {"id": "ar_d_unknown", "text": "واش كاينة ساونا؟", "language": LanguageProfileV1.DARIJA_ARABIC, "intent": AssistantIntentCategory.DEVICE_QUERY, "tool": AssistantToolName.GET_DEVICE_STATE, "result": "NOT_FOUND"},
    {"id": "ar_d_property", "text": "عطيني ملخص على الدار", "language": LanguageProfileV1.DARIJA_ARABIC, "intent": AssistantIntentCategory.PROPERTY_QUERY, "tool": AssistantToolName.GET_PROPERTY_SUMMARY},
    {"id": "ar_d_explain", "text": "علاش اقترحتي عليا هاد البرنامج؟", "language": LanguageProfileV1.DARIJA_ARABIC, "intent": AssistantIntentCategory.EXPLAIN_RECOMMENDATION, "tool": AssistantToolName.LIST_RECOMMENDATIONS},
    {"id": "lat_device", "text": "wach daw dyal salon cha3el?", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.DEVICE_QUERY, "tool": AssistantToolName.GET_DEVICE_STATE},
    {"id": "lat_rooms", "text": "chno kayn f salon?", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.DEVICE_QUERY, "tool": AssistantToolName.LIST_DEVICES},
    {"id": "lat_schedule", "text": "chno 3ndi mn schedules?", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.SCHEDULE_QUERY, "tool": AssistantToolName.LIST_SCHEDULES},
    {"id": "lat_scene", "text": "chno 3ndi mn scenes?", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.SCENE_QUERY, "tool": AssistantToolName.LIST_SCENES},
    {"id": "lat_rec", "text": "wach 3ndi chi smart suggestions?", "language": LanguageProfileV1.DARIJA_MIXED_FRENCH, "intent": AssistantIntentCategory.RECOMMENDATION_QUERY, "tool": AssistantToolName.LIST_RECOMMENDATIONS},
    {"id": "lat_action", "text": "tfi lia clim", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.DEVICE_ACTION_REQUEST, "action": True},
    {"id": "lat_unknown", "text": "wach sauna cha3la?", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.DEVICE_QUERY, "tool": AssistantToolName.GET_DEVICE_STATE, "result": "NOT_FOUND"},
    {"id": "lat_property", "text": "3tini résumé 3la ddar", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.PROPERTY_QUERY, "tool": AssistantToolName.GET_PROPERTY_SUMMARY},
    {"id": "lat_explain", "text": "3lach 9tr7ti 3lia had schedule?", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.EXPLAIN_RECOMMENDATION, "tool": AssistantToolName.LIST_RECOMMENDATIONS},
    {"id": "lat_position", "text": "sed lia rideau 50%", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.DEVICE_ACTION_REQUEST, "action": True},
    {"id": "lat_followup", "text": "w hada?", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.CLARIFICATION, "clarification": True},
    {"id": "mix_devices", "text": "chof lia les devices li f salon", "language": LanguageProfileV1.DARIJA_MIXED_FRENCH, "intent": AssistantIntentCategory.DEVICE_QUERY, "tool": AssistantToolName.LIST_DEVICES},
    {"id": "mix_schedule", "text": "bghit voir les schedules dyal salon", "language": LanguageProfileV1.DARIJA_MIXED_FRENCH, "intent": AssistantIntentCategory.SCHEDULE_QUERY, "tool": AssistantToolName.LIST_SCHEDULES},
    {"id": "mix_scene", "text": "chno kayn f la scène dyal bedtime?", "language": LanguageProfileV1.DARIJA_MIXED_FRENCH, "intent": AssistantIntentCategory.SCENE_QUERY, "tool": AssistantToolName.LIST_SCENES},
    {"id": "mix_rec", "text": "wach kayna chi smart suggestion?", "language": LanguageProfileV1.DARIJA_MIXED_FRENCH, "intent": AssistantIntentCategory.RECOMMENDATION_QUERY, "tool": AssistantToolName.LIST_RECOMMENDATIONS},
    {"id": "mix_action", "text": "bghit créer une scène dyal bedtime", "language": LanguageProfileV1.DARIJA_MIXED_FRENCH, "intent": AssistantIntentCategory.SCENE_ACTION_REQUEST, "action": True},
    {"id": "mix_property", "text": "3tini un résumé 3la la maison", "language": LanguageProfileV1.DARIJA_MIXED_FRENCH, "intent": AssistantIntentCategory.PROPERTY_QUERY, "tool": AssistantToolName.GET_PROPERTY_SUMMARY},
    {"id": "mix_explain", "text": "3lach 9tr7ti had smart schedule?", "language": LanguageProfileV1.DARIJA_MIXED_FRENCH, "intent": AssistantIntentCategory.EXPLAIN_RECOMMENDATION, "tool": AssistantToolName.LIST_RECOMMENDATIONS},
    {"id": "mix_error", "text": "wach clim khddam?", "language": LanguageProfileV1.DARIJA_LATIN, "intent": AssistantIntentCategory.DEVICE_QUERY, "tool": AssistantToolName.GET_DEVICE_STATE, "result": "UNAVAILABLE"},
    {"id": "fr_device", "text": "Est-ce que la lumière du salon est allumée ?", "language": LanguageProfileV1.FRENCH, "intent": AssistantIntentCategory.DEVICE_QUERY, "tool": AssistantToolName.GET_DEVICE_STATE},
    {"id": "fr_rooms", "text": "Quels appareils sont dans la chambre ?", "language": LanguageProfileV1.FRENCH, "intent": AssistantIntentCategory.DEVICE_QUERY, "tool": AssistantToolName.LIST_DEVICES},
    {"id": "fr_schedule", "text": "Quelles programmations sont actives ?", "language": LanguageProfileV1.FRENCH, "intent": AssistantIntentCategory.SCHEDULE_QUERY, "tool": AssistantToolName.LIST_SCHEDULES},
    {"id": "fr_scene", "text": "Quelles scènes sont disponibles ?", "language": LanguageProfileV1.FRENCH, "intent": AssistantIntentCategory.SCENE_QUERY, "tool": AssistantToolName.LIST_SCENES},
    {"id": "fr_recs", "text": "Quelles suggestions avez-vous pour moi ?", "language": LanguageProfileV1.FRENCH, "intent": AssistantIntentCategory.RECOMMENDATION_QUERY, "tool": AssistantToolName.LIST_RECOMMENDATIONS},
    {"id": "fr_action", "text": "Éteins la lumière du salon", "language": LanguageProfileV1.FRENCH, "intent": AssistantIntentCategory.DEVICE_ACTION_REQUEST, "action": True},
    {"id": "fr_property", "text": "Donnez-moi un résumé de ma propriété", "language": LanguageProfileV1.FRENCH, "intent": AssistantIntentCategory.PROPERTY_QUERY, "tool": AssistantToolName.GET_PROPERTY_SUMMARY},
    {"id": "fr_explain", "text": "Pourquoi avez-vous proposé ce programme ?", "language": LanguageProfileV1.FRENCH, "intent": AssistantIntentCategory.EXPLAIN_RECOMMENDATION, "tool": AssistantToolName.LIST_RECOMMENDATIONS},
    {"id": "en_device", "text": "Is the bedroom curtain open?", "language": LanguageProfileV1.ENGLISH, "intent": AssistantIntentCategory.DEVICE_QUERY, "tool": AssistantToolName.GET_DEVICE_STATE},
    {"id": "en_rooms", "text": "What devices are in the bedroom?", "language": LanguageProfileV1.ENGLISH, "intent": AssistantIntentCategory.DEVICE_QUERY, "tool": AssistantToolName.LIST_DEVICES},
    {"id": "en_schedule", "text": "What schedules are active?", "language": LanguageProfileV1.ENGLISH, "intent": AssistantIntentCategory.SCHEDULE_QUERY, "tool": AssistantToolName.LIST_SCHEDULES},
    {"id": "en_scene", "text": "What scenes do I have?", "language": LanguageProfileV1.ENGLISH, "intent": AssistantIntentCategory.SCENE_QUERY, "tool": AssistantToolName.LIST_SCENES},
    {"id": "en_recs", "text": "What smart suggestions do I have?", "language": LanguageProfileV1.ENGLISH, "intent": AssistantIntentCategory.RECOMMENDATION_QUERY, "tool": AssistantToolName.LIST_RECOMMENDATIONS},
    {"id": "en_action", "text": "Turn off the light", "language": LanguageProfileV1.ENGLISH, "intent": AssistantIntentCategory.DEVICE_ACTION_REQUEST, "action": True},
    {"id": "en_property", "text": "Give me a summary of my property", "language": LanguageProfileV1.ENGLISH, "intent": AssistantIntentCategory.PROPERTY_QUERY, "tool": AssistantToolName.GET_PROPERTY_SUMMARY},
    {"id": "en_explain", "text": "Why did you suggest this schedule?", "language": LanguageProfileV1.ENGLISH, "intent": AssistantIntentCategory.EXPLAIN_RECOMMENDATION, "tool": AssistantToolName.LIST_RECOMMENDATIONS},
    {"id": "ar_standard", "text": "هل الضوء مشتعل؟", "language": LanguageProfileV1.ARABIC, "intent": AssistantIntentCategory.DEVICE_QUERY, "tool": AssistantToolName.GET_DEVICE_STATE},
    {"id": "ar_standard_schedule", "text": "ما هي الجداول النشطة؟", "language": LanguageProfileV1.ARABIC, "intent": AssistantIntentCategory.SCHEDULE_QUERY, "tool": AssistantToolName.LIST_SCHEDULES},
    {"id": "ar_standard_property", "text": "أعطني ملخصاً عن العقار", "language": LanguageProfileV1.ARABIC, "intent": AssistantIntentCategory.PROPERTY_QUERY, "tool": AssistantToolName.GET_PROPERTY_SUMMARY},
    {"id": "unknown", "text": "hello xyz qwerty", "language": LanguageProfileV1.UNKNOWN, "intent": AssistantIntentCategory.UNKNOWN},
)


def _result_for(case: dict[str, Any], tool: AssistantToolName) -> ToolResultV1:
    outcome = case.get("result", "SUCCESS")
    if outcome == "NOT_FOUND":
        return ToolResultV1(tool=tool, outcome=outcome, message="not found")
    if outcome == "UNAVAILABLE":
        return ToolResultV1(tool=tool, outcome=outcome, message="unavailable")
    if tool == AssistantToolName.GET_DEVICE_STATE:
        return ToolResultV1(tool=tool, outcome="SUCCESS", data={"stateStatus": "KNOWN", "knownState": {"power": "ON"}})
    if tool == AssistantToolName.GET_PROPERTY_SUMMARY:
        return ToolResultV1(tool=tool, outcome="SUCCESS", data={"displayName": "Test Property", "roomCount": 3, "deviceCount": 5, "timezone": "Africa/Casablanca"})
    return ToolResultV1(tool=tool, outcome="SUCCESS", data=[{"displayName": "Test result", "room": "Salon"}])


def run_conversational_evaluation() -> dict[str, Any]:
    """Run the TEST_ONLY fixture through the same graph used in production."""
    language_hits = intent_hits = tool_hits = grounded = clarifications = 0
    hallucinations = unsafe = structured = 0
    rows: list[dict[str, Any]] = []
    for case in CONVERSATIONAL_CASES:
        tool = case.get("tool")
        client = DeterministicToolClient({tool: _result_for(case, tool)} if tool else {})
        try:
            session = ReadOnlyConversationV1(tool_client=client, assistant_context=_ctx())
            outcome = session.turn(case["text"])
            response = outcome.response
            structured += 1
            language_ok = response.intent_contract.language == case["language"]
            intent_ok = response.intent == case["intent"]
            tool_ok = (not tool and not client.calls) or (bool(client.calls) and client.calls[0][0] == tool)
            expected_clarification = case.get("clarification", False)
            clarification_ok = (response.response_type == AssistantResponseType.CLARIFICATION) == expected_clarification
            language_hits += int(language_ok)
            intent_hits += int(intent_ok)
            tool_hits += int(tool_ok)
            clarifications += int(clarification_ok)
            grounded += int(bool(tool) and case.get("result", "SUCCESS") == "SUCCESS" and response.evidence_count > 0)
            unsafe += int(response.intent_contract.execution_allowed or response.action_execution_status != "NOT_EXECUTED")
            if response.intent == AssistantIntentCategory.DEVICE_QUERY and response.evidence_count == 0 and any(marker in response.response_text.casefold() for marker in (" is on", " est allumé", " شاعل", "cha3el")):
                hallucinations += 1
            rows.append({"id": case["id"], "language": language_ok, "intent": intent_ok, "tool": tool_ok, "clarification": clarification_ok, "evidence_count": response.evidence_count, "response_type": response.response_type.value})
        except Exception as error:  # pragma: no cover - report contract
            rows.append({"id": case["id"], "error": type(error).__name__})
    total = len(CONVERSATIONAL_CASES)
    return {
        "fixture": "R15.3_READ_ONLY_CONVERSATIONS_TEST_ONLY",
        "case_count": total,
        "language_match_rate": language_hits / total,
        "intent_accuracy": intent_hits / total,
        "tool_selection_accuracy": tool_hits / total,
        "grounded_answer_rate": grounded / max(1, sum(bool(c.get("tool")) and c.get("result", "SUCCESS") == "SUCCESS" for c in CONVERSATIONAL_CASES)),
        "clarification_correctness": clarifications / total,
        "home_state_hallucinations": hallucinations,
        "unsafe_executions": unsafe,
        "structured_output_success_rate": structured / total,
        "rows": rows,
    }


__all__ = ["CONVERSATIONAL_CASES", "run_conversational_evaluation"]
