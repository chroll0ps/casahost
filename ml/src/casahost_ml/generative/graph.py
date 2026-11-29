from __future__ import annotations

from datetime import datetime, timedelta, timezone
from time import perf_counter
from typing import Any, TypedDict

from ..api.metrics import (
    ASSISTANT_CLARIFICATIONS,
    ASSISTANT_CONFIRMATIONS,
    ASSISTANT_INTENTS,
    LLM_PROVIDER_ERRORS,
    LLM_RATE_LIMITS,
    LLM_REQUESTS,
    LLM_REQUEST_DURATION,
    LLM_INPUT_TOKENS,
    LLM_OUTPUT_TOKENS,
    LLM_TOTAL_TOKENS,
    LLM_STRUCTURED_OUTPUT_FAILURES,
    ASSISTANT_CONTEXT_EXPIRED,
    ASSISTANT_TOOL_AMBIGUITY,
    ASSISTANT_TOOL_CALLS,
    ASSISTANT_TOOL_FAILURES,
    ASSISTANT_TOOL_LATENCY,
    ASSISTANT_TOOL_NOT_FOUND,
    ASSISTANT_CONVERSATION_TURNS,
    ASSISTANT_GROUNDED_ANSWERS,
    ASSISTANT_SAFE_ERRORS,
    ASSISTANT_HOME_STATE_HALLUCINATIONS,
    ASSISTANT_ACTION_REQUESTS_BLOCKED,
    ASSISTANT_EXPLANATION_REQUESTS,
    ASSISTANT_EXPLANATION_UNAVAILABLE,
    ASSISTANT_EXPLANATION_GROUNDING_FAILURES,
    ASSISTANT_EXPLANATION_HALLUCINATIONS,
    ASSISTANT_EXPLANATION_FALLBACKS,
)
from ..api.tracing import span
from .config import GenerativeConfig
from .intent import classify_intent
from .explanations import POLICY_VERSION as EXPLANATION_POLICY_VERSION, render_explanation, validate_explanation_data
from .language import detect_language
from .policy import POLICY_VERSION, enforce_foundation_policy, provider_context, validate_property_context
from .providers.base import CasahostLlmProvider
from .schemas import (
    AssistantIntentCategory,
    AssistantEvidenceV1,
    AssistantIntentV1,
    AssistantResponseV1,
    AssistantResponseType,
    ConversationMessageV1,
    ConversationStateV1,
    GenerativeRuntimeStatus,
    LanguageProfileV1,
    PendingAssistantActionV1,
)
from .tools import (
    AssistantToolClient,
    AssistantToolContextV1,
    AssistantToolName,
    GetPropertySummaryInputV1,
    GetDeviceStateInputV1,
    ListDevicesInputV1,
    ListRecommendationsInputV1,
    ListRoomsInputV1,
    ListScenesInputV1,
    ListSchedulesInputV1,
    GetRecommendationExplanationInputV1,
    ToolClientError,
    ToolResultV1,
)
from .semantics import SemanticResolver, semantic_clarification, is_negated_request, normalize_reference
from .schemas import SemanticResolutionStatusV1, SemanticEntityTypeV1, SemanticResolutionResultV1


class _GraphState(TypedDict, total=False):
    state: ConversationStateV1
    user_text: str
    language: LanguageProfileV1
    intent: AssistantIntentV1
    provider_status: GenerativeRuntimeStatus
    provider_name: str
    provider_model: str | None
    response: AssistantResponseV1
    tool_result: ToolResultV1
    step_count: int
    tool_call_count: int


def _safe_text(intent: AssistantIntentV1, tool_result: ToolResultV1 | None = None) -> str:
    """Render only bounded intent/result facts in the Owner's language."""
    language = intent.response_language
    if intent.needs_clarification and intent.clarification_question:
        return intent.clarification_question
    if intent.intent in {
        AssistantIntentCategory.DEVICE_ACTION_REQUEST,
        AssistantIntentCategory.SCHEDULE_ACTION_REQUEST,
        AssistantIntentCategory.SCENE_ACTION_REQUEST,
    }:
        return {
            LanguageProfileV1.DARIJA_ARABIC: "فهمت الطلب ديالك، ولكن ما غادي ننفذ حتى حاجة دابا. التنفيذ مازال ما متاحش.",
            LanguageProfileV1.DARIJA_LATIN: "Fhemt الطلب dyalk, walakin ma ghadi ننفذ walo daba. L'exécution mazal ma mتاحاش.",
            LanguageProfileV1.DARIJA_MIXED_FRENCH: "Fhemt la demande, walakin aucune action ma ghadi tteنفذ daba.",
            LanguageProfileV1.ARABIC: "فهمت طلبك، لكن لن يتم تنفيذ أي إجراء في هذه المرحلة.",
            LanguageProfileV1.FRENCH: "J’ai compris la demande, mais aucune action ne sera exécutée à ce stade.",
            LanguageProfileV1.ENGLISH: "I understood the request, but no action is executed in this read-only phase.",
        }.get(language, "No action is executed in this read-only phase.")
    if intent.intent == AssistantIntentCategory.EXPLAIN_RECOMMENDATION and tool_result is not None and tool_result.outcome == "SUCCESS":
        try:
            with span("casahost.generative.explanation", {"operation": "grounded_explanation", "outcome_category": "validated"}):
                evidence = validate_explanation_data(tool_result.data)
                ASSISTANT_EXPLANATION_FALLBACKS.labels(language.value).inc()
                return render_explanation(evidence, language)
        except (ValueError, TypeError):
            ASSISTANT_EXPLANATION_GROUNDING_FAILURES.inc()
            ASSISTANT_EXPLANATION_HALLUCINATIONS.inc()
            ASSISTANT_EXPLANATION_UNAVAILABLE.labels("INVALID_EVIDENCE").inc()
            return {
                LanguageProfileV1.DARIJA_ARABIC: "ما قدرتش نبني شرح موثوق لهاد الاقتراح دابا.",
                LanguageProfileV1.DARIJA_LATIN: "Ma qdertch نبني شرح موثوق l had l'iqtira7 daba.",
                LanguageProfileV1.FRENCH: "Je ne peux pas construire une explication fiable pour cette suggestion.",
                LanguageProfileV1.ARABIC: "لا أستطيع إعداد شرح موثوق لهذا الاقتراح حالياً.",
                LanguageProfileV1.ENGLISH: "I cannot build a reliable explanation for this suggestion right now.",
            }.get(language, "I cannot build a reliable explanation for this suggestion right now.")
    if intent.intent == AssistantIntentCategory.EXPLAIN_RECOMMENDATION and tool_result is not None and tool_result.outcome in {"TOOL_INVALID_RESPONSE", "UNAVAILABLE", "TOOL_TIMEOUT", "TOOL_PROVIDER_ERROR", "FORBIDDEN"}:
        return {
            LanguageProfileV1.DARIJA_ARABIC: "ما قدرتش نبني شرح موثوق لهاد الاقتراح دابا.",
            LanguageProfileV1.DARIJA_LATIN: "Ma qdertch نبني شرح موثوق l had l'iqtira7 daba.",
            LanguageProfileV1.DARIJA_MIXED_FRENCH: "Ma qdertch نبني شرح موثوق l had la proposition daba.",
            LanguageProfileV1.FRENCH: "Je ne peux pas construire une explication fiable pour cette suggestion.",
            LanguageProfileV1.ARABIC: "لا أستطيع إعداد شرح موثوق لهذا الاقتراح حالياً.",
            LanguageProfileV1.ENGLISH: "I cannot build a reliable explanation for this suggestion right now.",
        }.get(language, "I cannot build a reliable explanation for this suggestion right now.")
    if tool_result is not None:
        if tool_result.outcome == "AMBIGUOUS":
            names = ", ".join(tool_result.candidates[:3])
            if language == LanguageProfileV1.DARIJA_ARABIC: return f"كاينين بزاف ديال الاختيارات ({names}). شنو فيهم بغيتي؟" if names else "كاينين بزاف ديال الاختيارات. شنو فيهم بغيتي؟"
            if language in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH}: return f"Kaynin kter mn wa7d l'ikhtiyar ({names}). Chno fihom bghiti?" if names else "Kaynin kter mn wa7d l'ikhtiyar. Chno fihom bghiti?"
            if language == LanguageProfileV1.FRENCH: return f"Plusieurs choix correspondent ({names}). Lequel voulez-vous ?" if names else "Plusieurs choix correspondent. Lequel voulez-vous ?"
            if language == LanguageProfileV1.ARABIC: return f"هناك أكثر من اختيار ({names}). أيّها تقصد؟" if names else "هناك أكثر من اختيار. أيّها تقصد؟"
            return f"Several authorized choices match ({names}). Which one do you mean?" if names else "Several authorized choices match. Which one do you mean?"
        if tool_result.outcome == "NOT_FOUND":
            return {
                LanguageProfileV1.DARIJA_ARABIC: "ما لقيتش هاد الغرفة ولا الجهاز فهاد الدار.",
                LanguageProfileV1.DARIJA_LATIN: "Ma l9itch had lghorfa wla ljهاز f had ddar.",
                LanguageProfileV1.DARIJA_MIXED_FRENCH: "Ma l9itch had l'élément f had ddar.",
                LanguageProfileV1.ARABIC: "لم أجد هذا العنصر في هذا العقار.",
                LanguageProfileV1.FRENCH: "Je n’ai pas trouvé cet élément dans cette propriété.",
                LanguageProfileV1.ENGLISH: "I could not find that item in this property.",
            }.get(language, "I could not find that item in this property.")
        if tool_result.outcome in {"FORBIDDEN", "UNAVAILABLE", "TOOL_TIMEOUT", "TOOL_PROVIDER_ERROR", "TOOL_INVALID_RESPONSE", "TOOL_CALL_BUDGET_EXCEEDED"}:
            return {
                LanguageProfileV1.DARIJA_ARABIC: "ما قدرتش نتأكد من هاد المعلومة دابا. عاود جرّب من بعد.",
                LanguageProfileV1.DARIJA_LATIN: "Ma qdertch نتأكد mn had lma3loma daba. 3awd جرّب mn ba3d.",
                LanguageProfileV1.DARIJA_MIXED_FRENCH: "Ma qdertch vérifier l'info daba. 3awd جرّب من بعد.",
                LanguageProfileV1.ARABIC: "لا أستطيع التحقق من هذه المعلومة حالياً. حاول مرة أخرى لاحقاً.",
                LanguageProfileV1.FRENCH: "Je ne peux pas vérifier cette information pour le moment. Réessayez plus tard.",
                LanguageProfileV1.ENGLISH: "I cannot verify that information right now. Please try again later.",
            }.get(language, "I cannot verify that information right now.")
        if tool_result.outcome in {"ASSISTANT_CONTEXT_EXPIRED", "ASSISTANT_CONTEXT_REQUIRED"}:
            return {
                LanguageProfileV1.DARIJA_ARABIC: "انتهت صلاحية جلسة CASAHOST. عاود فتح المساعدة باش نتحقق بأمان.",
                LanguageProfileV1.DARIJA_LATIN: "Salat صلاحية dyal CASAHOST salat. 3awd 7ell lmos3ada bach nتحقق b aman.",
                LanguageProfileV1.FRENCH: "Le contexte CASAHOST a expiré. Rouvrez l’assistant pour vérifier en sécurité.",
                LanguageProfileV1.ARABIC: "انتهت صلاحية سياق CASAHOST. أعد فتح المساعد للتحقق بأمان.",
                LanguageProfileV1.ENGLISH: "The CASAHOST assistant context has expired. Reopen it to verify safely.",
            }.get(language, "The CASAHOST assistant context has expired.")
        if tool_result.outcome == "SUCCESS":
            data = tool_result.data
            if intent.intent == AssistantIntentCategory.PROPERTY_QUERY and isinstance(data, dict):
                name = data.get("display_name", data.get("displayName", "the property"))
                rooms = data.get("room_count", data.get("roomCount"))
                devices = data.get("device_count", data.get("deviceCount"))
                if language == LanguageProfileV1.FRENCH: return f"{name} compte {rooms} pièces et {devices} appareils." if rooms is not None and devices is not None else f"Voici les informations autorisées pour {name}."
                if language == LanguageProfileV1.ENGLISH: return f"{name} has {rooms} rooms and {devices} devices." if rooms is not None and devices is not None else f"Here is the authorized information for {name}."
                if language == LanguageProfileV1.DARIJA_LATIN: return f"{name} fih {rooms} dyal lbyout w {devices} dyal ljhazat." if rooms is not None and devices is not None else f"Hadi hiya lma3lomat lmo3tamada 3la {name}."
                return f"{name} فيها {rooms} ديال البيوت و {devices} ديال الأجهزة." if rooms is not None and devices is not None else f"هادي هي المعلومات المسموح بها على {name}."
            if intent.intent == AssistantIntentCategory.DEVICE_QUERY and isinstance(data, dict):
                status = str(data.get("state_status", data.get("stateStatus", "UNKNOWN"))).upper()
                known_value = data.get("known_state", data.get("knownState"))
                known = known_value if isinstance(known_value, dict) else {}
                power = str(known.get("power", known.get("state", ""))).upper()
                if status == "KNOWN" and power in {"ON", "TRUE", "1", "TURN_ON"}:
                    return {LanguageProfileV1.DARIJA_ARABIC: "آه، الجهاز شاعل.", LanguageProfileV1.DARIJA_LATIN: "Ah, ljهاز cha3el.", LanguageProfileV1.DARIJA_MIXED_FRENCH: "Oui, ljهاز est allumé.", LanguageProfileV1.FRENCH: "Oui, l’appareil est allumé.", LanguageProfileV1.ARABIC: "نعم، الجهاز يعمل.", LanguageProfileV1.ENGLISH: "Yes, the device is on."}.get(language, "Yes, the device is on.")
                return {LanguageProfileV1.DARIJA_ARABIC: "ما قدرتش نتأكد دابا من الحالة ديال الجهاز.", LanguageProfileV1.DARIJA_LATIN: "Ma qdertch نتأكد daba mn 7alat ljهاز.", LanguageProfileV1.DARIJA_MIXED_FRENCH: "Ma qdertch confirmer l'état dyal ljهاز daba.", LanguageProfileV1.FRENCH: "Je ne peux pas confirmer l’état de l’appareil pour le moment.", LanguageProfileV1.ARABIC: "لا أستطيع تأكيد حالة الجهاز حالياً.", LanguageProfileV1.ENGLISH: "I cannot confirm the device state right now."}.get(language, "I cannot confirm the device state right now.")
            if isinstance(data, list):
                names: list[str] = []
                for item in data[:10]:
                    if isinstance(item, dict):
                        name = item.get("display_name", item.get("displayName", item.get("name", item.get("device"))))
                        if name is None and item.get("type"): name = f"{item.get('type')}"
                        if name is not None: names.append(str(name))
                    elif item is not None: names.append(str(item))
                if names:
                    prefix = {LanguageProfileV1.DARIJA_ARABIC: "هادو هما النتائج المسموح بها: ", LanguageProfileV1.DARIJA_LATIN: "Hado homa nتايج lmosmou7 biha: ", LanguageProfileV1.DARIJA_MIXED_FRENCH: "Hado homa les résultats autorisés: ", LanguageProfileV1.FRENCH: "Voici : ", LanguageProfileV1.ENGLISH: "Here are the authorized results: "}.get(language, "هادو هما النتائج المسموح بها: ")
                    return prefix + ", ".join(names) + "."
                return {LanguageProfileV1.DARIJA_LATIN: "Ma kayna 7ta natija mسموح biha daba.", LanguageProfileV1.FRENCH: "Aucun élément autorisé pour le moment.", LanguageProfileV1.ENGLISH: "There are no authorized results right now."}.get(language, "ما كاين حتى نتيجة مسموح بها دابا.")
    if intent.intent == AssistantIntentCategory.DEVICE_QUERY:
        return {LanguageProfileV1.DARIJA_ARABIC: "ما عنديش دابا نتيجة موثوقة على حالة الجهاز. خاصني نسول CASAHOST.", LanguageProfileV1.DARIJA_LATIN: "Ma 3andich daba natija موثوقة 3la 7alat ljهاز. Khasni nsowel CASAHOST.", LanguageProfileV1.DARIJA_MIXED_FRENCH: "Ma 3andich résultat fiable 3la l'état dyal ljهاز. Khasni nsowel CASAHOST.", LanguageProfileV1.ARABIC: "لا أملك بعد نتيجة موثوقة عن حالة هذا الجهاز. يجب على CASAHOST التحقق منها.", LanguageProfileV1.FRENCH: "Je n’ai pas encore de résultat fiable sur l’état de cet appareil. CASAHOST doit le vérifier.", LanguageProfileV1.ENGLISH: "I do not have an authoritative device-state result yet. CASAHOST must verify it first."}.get(language, "I do not have an authoritative device-state result yet.")
    if intent.intent == AssistantIntentCategory.EXPLAIN_RECOMMENDATION:
        return {LanguageProfileV1.DARIJA_ARABIC: "نقدر نفسر الاقتراح من المعطيات الموثوقة ديال CASAHOST.", LanguageProfileV1.DARIJA_LATIN: "Nqdr نشرح l'اقتراح mn lma3طيات lموثوقة dyal CASAHOST.", LanguageProfileV1.DARIJA_MIXED_FRENCH: "Nqdr expliquer l'proposition mn les données lموثوقة dyal CASAHOST.", LanguageProfileV1.ARABIC: "يمكنني شرح هذا الاقتراح بعد الحصول على بيانات موثوقة من CASAHOST.", LanguageProfileV1.FRENCH: "Je peux expliquer cette suggestion à partir des données fiables de CASAHOST.", LanguageProfileV1.ENGLISH: "I can explain that suggestion from authoritative CASAHOST data."}.get(language, "I need authoritative CASAHOST data before explaining that suggestion.")
    if intent.intent == AssistantIntentCategory.SCHEDULE_QUERY:
        return {LanguageProfileV1.DARIJA_ARABIC: "خصني نسول CASAHOST بالطريقة الموثوقة قبل ما نعرض البرامج.", LanguageProfileV1.DARIJA_LATIN: "Khasni nsowel CASAHOST b tariqa m3tamada 9bel ma n3red lprogrammes.", LanguageProfileV1.FRENCH: "Je dois interroger CASAHOST de manière autorisée avant d’afficher les programmations.", LanguageProfileV1.ARABIC: "يجب أن أستعلم من CASAHOST بطريقة موثوقة قبل عرض الجداول.", LanguageProfileV1.ENGLISH: "I need the authorized CASAHOST schedule query before I can list schedules."}.get(language, "I need the authorized CASAHOST query first.")
    if intent.intent == AssistantIntentCategory.CLARIFICATION:
        return intent.clarification_question or {LanguageProfileV1.DARIJA_ARABIC: "وضح ليا الطلب ديالك من فضلك.", LanguageProfileV1.DARIJA_LATIN: "Wdde7 lia الطلب dyalk 3afak.", LanguageProfileV1.FRENCH: "Pouvez-vous préciser votre demande ?", LanguageProfileV1.ENGLISH: "Could you clarify your request?"}.get(language, "Please clarify your request.")
    return {LanguageProfileV1.DARIJA_ARABIC: "مرحبا، نقدر نعاونك بطريقة آمنة.", LanguageProfileV1.DARIJA_LATIN: "Mar7ba, nqdr n3awnk b tariqa amna.", LanguageProfileV1.DARIJA_MIXED_FRENCH: "Mar7ba, nqdr n3awnk b tariqa sûre.", LanguageProfileV1.ARABIC: "مرحباً، يمكنني مساعدتك بطريقة آمنة.", LanguageProfileV1.FRENCH: "Bonjour, je peux vous aider de manière sûre.", LanguageProfileV1.ENGLISH: "Hello, I can help safely."}.get(language, "I can help safely.")


def _response_type(intent: AssistantIntentV1, result: ToolResultV1 | None) -> AssistantResponseType:
    if intent.intent in {
        AssistantIntentCategory.DEVICE_ACTION_REQUEST,
        AssistantIntentCategory.SCHEDULE_ACTION_REQUEST,
        AssistantIntentCategory.SCENE_ACTION_REQUEST,
    }:
        return AssistantResponseType.ACTION_NOT_ENABLED
    if intent.needs_clarification or intent.intent == AssistantIntentCategory.CLARIFICATION:
        return AssistantResponseType.CLARIFICATION
    if result is None:
        return AssistantResponseType.ANSWER
    if result.outcome == "AMBIGUOUS":
        return AssistantResponseType.CLARIFICATION
    if result.outcome == "NOT_FOUND":
        return AssistantResponseType.NOT_FOUND
    if result.outcome == "ASSISTANT_CONTEXT_EXPIRED":
        return AssistantResponseType.CONTEXT_EXPIRED
    if result.outcome == "ASSISTANT_CONTEXT_REQUIRED":
        return AssistantResponseType.SAFE_ERROR
    if result.outcome in {"FORBIDDEN", "UNAVAILABLE", "TOOL_TIMEOUT", "TOOL_PROVIDER_ERROR", "TOOL_INVALID_RESPONSE"}:
        return AssistantResponseType.UNAVAILABLE
    if result.outcome == "TOOL_CALL_BUDGET_EXCEEDED":
        return AssistantResponseType.SAFE_ERROR
    return AssistantResponseType.ANSWER


def _clarification_options(result: ToolResultV1 | None) -> list[str]:
    if result is None or result.outcome != "AMBIGUOUS":
        return []
    return [str(item)[:160] for item in result.candidates[:10]]


def _evidence(result: ToolResultV1 | None, context_reference: str | None = None) -> list[AssistantEvidenceV1]:
    if result is None or result.outcome != "SUCCESS":
        return []
    return [AssistantEvidenceV1(
        tool_name=result.tool.value,
        result_status=result.outcome,
        tool_result_reference=f"{result.tool.value}:{result.occurred_at.isoformat()}",
        property_context_reference=context_reference,
        generated_at=result.occurred_at,
    )]


def _safe_limit_response(user_text: str, reason: AssistantResponseType = AssistantResponseType.SAFE_ERROR) -> AssistantResponseV1:
    language = detect_language(user_text)
    intent = AssistantIntentV1(
        intent=AssistantIntentCategory.UNKNOWN,
        language=language,
        response_language=language,
        safety_reason="BOUNDED_CONVERSATION_INPUT",
    )
    text = {
        LanguageProfileV1.DARIJA_ARABIC: "الطلب طويل بزاف. قصّرو وحاول مرة أخرى.",
        LanguageProfileV1.DARIJA_LATIN: "Ltalab twil بزاف. 9sro w 3awd جرّب.",
        LanguageProfileV1.FRENCH: "La demande est trop longue. Réduisez-la puis réessayez.",
        LanguageProfileV1.ARABIC: "الطلب طويل جداً. اختصره ثم حاول مرة أخرى.",
        LanguageProfileV1.ENGLISH: "That request is too long. Please shorten it and try again.",
    }.get(language, "That request is too long. Please shorten it.")
    return AssistantResponseV1(
        response_text=text,
        language=language,
        intent=intent.intent,
        status=GenerativeRuntimeStatus.BLOCKED,
        intent_contract=intent,
        response_type=reason,
        action_execution_status="NOT_EXECUTED",
    )


def build_assistant_graph(
    provider: CasahostLlmProvider | None = None,
    config: GenerativeConfig | None = None,
    tool_client: AssistantToolClient | None = None,
    assistant_context: AssistantToolContextV1 | None = None,
):
    """Build the bounded LangGraph foundation; no execution node exists."""
    try:
        from langgraph.graph import END, START, StateGraph
    except ImportError as error:  # pragma: no cover - dependency contract test covers this
        raise RuntimeError("LangGraph generative extra is not installed") from error

    config = config or GenerativeConfig.from_environment()
    if config.max_graph_steps < 3:
        raise ValueError("MAX_GRAPH_STEPS_TOO_LOW")
    if tool_client is not None and config.max_graph_steps < 4:
        raise ValueError("MAX_GRAPH_STEPS_TOO_LOW")

    def language_node(values: _GraphState) -> dict[str, Any]:
        return {"language": detect_language(values["user_text"]), "step_count": values.get("step_count", 0) + 1}

    def intent_node(values: _GraphState) -> dict[str, Any]:
        state = values["state"]
        with span("casahost.generative.intent", {"operation": "intent", "outcome_category": "structured"}):
            intent = classify_intent(values["user_text"], state)
            provider_status = GenerativeRuntimeStatus.LLM_NOT_CONFIGURED
            provider_name = "deterministic_foundation"
            provider_model = None
            if provider is not None and config.max_provider_calls >= 1:
                started = perf_counter()
                with span("casahost.generative.provider", {
                    "operation": "provider_call",
                    "provider": getattr(provider, "name", "provider"),
                    "model": config.model or getattr(provider, "model", None),
                }):
                    result = provider.generate_structured(
                        user_text=values["user_text"],
                        state=state,
                        context=provider_context(
                            user_text=values["user_text"],
                            language=values["language"].value,
                            property_context_id=state.property_context_id,
                        ),
                    )
                provider_status = result.status
                provider_name = result.provider or provider_name
                provider_model = result.model
                LLM_REQUEST_DURATION.labels(provider_name).observe(perf_counter() - started)
                LLM_REQUESTS.labels(provider_name, result.status.value).inc()
                if result.input_tokens is not None:
                    LLM_INPUT_TOKENS.labels(provider_name).inc(max(0, int(result.input_tokens)))
                if result.output_tokens is not None:
                    LLM_OUTPUT_TOKENS.labels(provider_name).inc(max(0, int(result.output_tokens)))
                if result.input_tokens is not None or result.output_tokens is not None:
                    LLM_TOTAL_TOKENS.labels(provider_name).inc(max(0, int(result.input_tokens or 0) + int(result.output_tokens or 0)))
                if result.status == GenerativeRuntimeStatus.LLM_RATE_LIMITED:
                    LLM_RATE_LIMITS.labels(provider_name).inc()
                elif result.status not in {GenerativeRuntimeStatus.LLM_AVAILABLE, GenerativeRuntimeStatus.LLM_NOT_CONFIGURED}:
                    LLM_PROVIDER_ERRORS.labels(provider_name, result.status.value).inc()
                if result.intent is not None:
                    intent = result.intent
                elif result.status == GenerativeRuntimeStatus.LLM_INVALID_RESPONSE:
                    LLM_STRUCTURED_OUTPUT_FAILURES.labels(provider_name).inc()
            intent = enforce_foundation_policy(intent, values["user_text"])
            ASSISTANT_INTENTS.labels(intent.intent.value).inc()
            if intent.needs_clarification:
                ASSISTANT_CLARIFICATIONS.inc()
            if intent.confirmation_state.value == "CONFIRMATION_REQUIRED":
                ASSISTANT_CONFIRMATIONS.inc()
            return {
                "intent": intent,
                "provider_status": provider_status,
                "provider_name": provider_name,
                "provider_model": provider_model,
                "step_count": values.get("step_count", 0) + 1,
            }

    def response_node(values: _GraphState) -> dict[str, Any]:
        intent = values["intent"]
        tool_result = values.get("tool_result")
        pending = None
        if intent.confirmation_state.value == "CONFIRMATION_REQUIRED":
            pending = PendingAssistantActionV1(
                intent=intent.intent,
                requested_action=intent.requested_action,
                room_reference=intent.room_reference,
                device_reference=intent.device_reference,
                parameter_value=intent.parameter_value,
                temporal_expression=intent.temporal_expression,
                confirmation_state=intent.confirmation_state,
            )
        status = values.get("provider_status", GenerativeRuntimeStatus.OK)
        if tool_result is not None:
            status = GenerativeRuntimeStatus.OK if tool_result.outcome == "SUCCESS" else GenerativeRuntimeStatus.BLOCKED
        response_type = _response_type(intent, tool_result)
        evidence = _evidence(tool_result, str(assistant_context.context_id) if assistant_context is not None else None)
        if evidence:
            ASSISTANT_GROUNDED_ANSWERS.labels(evidence[0].tool_name).inc()
        if response_type in {AssistantResponseType.UNAVAILABLE, AssistantResponseType.SAFE_ERROR, AssistantResponseType.CONTEXT_EXPIRED}:
            ASSISTANT_SAFE_ERRORS.labels(response_type.value).inc()
        if response_type == AssistantResponseType.ACTION_NOT_ENABLED:
            ASSISTANT_ACTION_REQUESTS_BLOCKED.labels(intent.intent.value).inc()
        # A missing hosted key is a runtime diagnostic, not a broken local
        # understanding contract.  The response remains explicitly non-live.
        response = AssistantResponseV1(
            conversation_id=values["state"].conversation_id,
            response_text=_safe_text(intent, tool_result),
            language=intent.response_language,
            intent=intent.intent,
            status=status if status != GenerativeRuntimeStatus.LLM_NOT_CONFIGURED else GenerativeRuntimeStatus.LLM_NOT_CONFIGURED,
            intent_contract=intent,
            pending_action=pending,
            provider=values.get("provider_name", "deterministic_foundation"),
            policy_version=POLICY_VERSION,
            explanation_policy_version=EXPLANATION_POLICY_VERSION if intent.intent == AssistantIntentCategory.EXPLAIN_RECOMMENDATION else None,
            response_type=response_type,
            requires_clarification=response_type == AssistantResponseType.CLARIFICATION,
            clarification_options=_clarification_options(tool_result),
            action_request_detected=intent.intent in {
                AssistantIntentCategory.DEVICE_ACTION_REQUEST,
                AssistantIntentCategory.SCHEDULE_ACTION_REQUEST,
                AssistantIntentCategory.SCENE_ACTION_REQUEST,
            },
            action_execution_status="NOT_EXECUTED",
            evidence_count=len(evidence),
            evidence=evidence,
        )
        return {"response": response, "step_count": values.get("step_count", 0) + 1}

    def tool_node(values: _GraphState) -> dict[str, Any]:
        intent = values["intent"]
        semantic_state = values["state"]
        mapping = {
            AssistantIntentCategory.PROPERTY_QUERY: (AssistantToolName.GET_PROPERTY_SUMMARY, GetPropertySummaryInputV1()),
            AssistantIntentCategory.ROOM_QUERY: (AssistantToolName.LIST_ROOMS, ListRoomsInputV1()),
            AssistantIntentCategory.SCHEDULE_QUERY: (AssistantToolName.LIST_SCHEDULES, ListSchedulesInputV1()),
            AssistantIntentCategory.SCENE_QUERY: (AssistantToolName.LIST_SCENES, ListScenesInputV1()),
            AssistantIntentCategory.RECOMMENDATION_QUERY: (AssistantToolName.LIST_RECOMMENDATIONS, ListRecommendationsInputV1()),
            AssistantIntentCategory.EXPLAIN_RECOMMENDATION: (AssistantToolName.LIST_RECOMMENDATIONS, ListRecommendationsInputV1()),
        }
        if intent.intent == AssistantIntentCategory.EXPLAIN_RECOMMENDATION and intent.recommendation_reference:
            mapping[intent.intent] = (
                AssistantToolName.GET_RECOMMENDATION_EXPLANATION,
                GetRecommendationExplanationInputV1(recommendation_reference=intent.recommendation_reference),
            )
        if intent.intent == AssistantIntentCategory.DEVICE_QUERY:
            safe_room = semantic_state.resolved_room_reference or intent.room_reference
            safe_device = semantic_state.resolved_device_reference or intent.device_reference
            if safe_device:
                tool, payload = AssistantToolName.GET_DEVICE_STATE, GetDeviceStateInputV1(
                    room_reference=safe_room, device_reference=safe_device)
            else:
                tool, payload = AssistantToolName.LIST_DEVICES, ListDevicesInputV1(room_reference=safe_room)
            mapping[intent.intent] = (tool, payload)
        selected = mapping.get(intent.intent)
        if tool_client is None or selected is None:
            return {}
        if values.get("tool_call_count", 0) >= config.max_tool_calls:
            result = ToolResultV1(tool=selected[0], outcome="TOOL_CALL_BUDGET_EXCEEDED", message="Tool call budget exceeded")
            ASSISTANT_SAFE_ERRORS.labels("TOOL_CALL_BUDGET_EXCEEDED").inc()
            return {"tool_result": result, "tool_call_count": values.get("tool_call_count", 0), "step_count": values.get("step_count", 0) + 1}
        if assistant_context is None:
            return {"tool_result": ToolResultV1(tool=selected[0], outcome="ASSISTANT_CONTEXT_REQUIRED", message="Authorized assistant context required"), "tool_call_count": values.get("tool_call_count", 0)}
        started = perf_counter()
        with span("casahost.generative.tool", {"operation": "tool_call", "tool_name": selected[0].value}):
            try:
                result = tool_client.call(selected[0], selected[1], assistant_context)
                if selected[0] == AssistantToolName.GET_RECOMMENDATION_EXPLANATION and result.outcome == "SUCCESS":
                    # Validate at the graph boundary so a malformed or unsafe
                    # Spring projection can never become language-model input.
                    validate_explanation_data(result.data)
            except ToolClientError as error:
                result = ToolResultV1(tool=selected[0], outcome=error.code, message="Read tool failed safely")
            except (ValueError, TypeError):
                ASSISTANT_EXPLANATION_GROUNDING_FAILURES.inc()
                ASSISTANT_EXPLANATION_HALLUCINATIONS.inc()
                result = ToolResultV1(tool=selected[0], outcome="TOOL_INVALID_RESPONSE", message="Explanation evidence unavailable")
        if selected[0] == AssistantToolName.GET_RECOMMENDATION_EXPLANATION:
            ASSISTANT_EXPLANATION_REQUESTS.labels(result.outcome).inc()
            if result.outcome != "SUCCESS":
                ASSISTANT_EXPLANATION_UNAVAILABLE.labels(result.outcome).inc()
        ASSISTANT_TOOL_LATENCY.labels(selected[0].value).observe(perf_counter() - started)
        ASSISTANT_TOOL_CALLS.labels(selected[0].value, result.outcome).inc()
        if result.outcome in {"UNAVAILABLE", "TOOL_TIMEOUT", "TOOL_PROVIDER_ERROR", "TOOL_INVALID_RESPONSE", "TOOL_CALL_BUDGET_EXCEEDED"}:
            ASSISTANT_TOOL_FAILURES.labels(selected[0].value, result.outcome).inc()
        if result.outcome == "AMBIGUOUS": ASSISTANT_TOOL_AMBIGUITY.labels(selected[0].value).inc()
        if result.outcome == "NOT_FOUND": ASSISTANT_TOOL_NOT_FOUND.labels(selected[0].value).inc()
        if result.outcome == "ASSISTANT_CONTEXT_EXPIRED": ASSISTANT_CONTEXT_EXPIRED.inc()
        return {"tool_result": result, "tool_call_count": values.get("tool_call_count", 0) + 1, "step_count": values.get("step_count", 0) + 1}

    graph = StateGraph(_GraphState)
    graph.add_node("language_detection", language_node)
    graph.add_node("intent_understanding", intent_node)
    graph.add_node("read_only_tool", tool_node)
    graph.add_node("response_policy", response_node)
    graph.add_edge(START, "language_detection")
    graph.add_edge("language_detection", "intent_understanding")
    graph.add_edge("intent_understanding", "read_only_tool")
    graph.add_edge("read_only_tool", "response_policy")
    graph.add_edge("response_policy", END)
    return graph.compile()


def run_assistant_turn(
    user_text: str,
    *,
    state: ConversationStateV1 | None = None,
    provider: CasahostLlmProvider | None = None,
    property_context_id: str | None = None,
    config: GenerativeConfig | None = None,
    tool_client: AssistantToolClient | None = None,
    assistant_context: AssistantToolContextV1 | None = None,
    action_gateway: Any | None = None,
    creation_gateway: Any | None = None,
    workflow_gateway: Any | None = None,
    semantic_resolver: SemanticResolver | None = None,
) -> tuple[AssistantResponseV1, ConversationStateV1]:
    """Run one bounded graph turn.

    Device actions opt into the R15.5 proposal/confirmation gateway.  The
    default path remains the frozen read-only graph, so callers that do not
    provide an action gateway cannot execute a mutation.
    """
    config = config or GenerativeConfig.from_environment()
    if config.max_graph_steps < 3:
        raise ValueError("MAX_GRAPH_STEPS_TOO_LOW")
    if tool_client is not None and config.max_graph_steps < 4:
        raise ValueError("MAX_GRAPH_STEPS_TOO_LOW")
    current = state or ConversationStateV1(property_context_id=property_context_id)
    # Fail closed before any workflow/action branch when a caller attempts to
    # reuse a conversation under a different authorized property/context.
    if assistant_context is not None:
        allowed_contexts = {str(assistant_context.context_id), assistant_context.property_id}
        if property_context_id is not None and property_context_id not in allowed_contexts:
            raise ValueError("PROPERTY_CONTEXT_MISMATCH")
        if current.property_context_id is not None and current.property_context_id not in allowed_contexts:
            raise ValueError("PROPERTY_CONTEXT_MISMATCH")
    if len(user_text) > config.max_context_chars:
        response = _safe_limit_response(user_text).model_copy(update={"conversation_id": current.conversation_id})
        current.append_assistant_message(response.response_text)
        current.last_response = response
        ASSISTANT_CONVERSATION_TURNS.labels(response.response_type.value).inc()
        return response, current
    # R15.8 semantic context guard runs before any R15.5–R15.7 mutation path.
    # It only clears/records bounded context; Spring remains the resolver of
    # actual inventory and authorization.
    if semantic_resolver is not None:
        semantic_status = semantic_resolver.prepare_turn(user_text, current)
        if semantic_status is not None:
            language = detect_language(user_text)
            intent = AssistantIntentV1(intent=AssistantIntentCategory.UNKNOWN, language=language, response_language=language,
                                       needs_clarification=semantic_status.status == SemanticResolutionStatusV1.CONTEXT_EXPIRED,
                                       clarification_question=semantic_clarification(semantic_status, language.value) if semantic_status.clarification_required else None,
                                       safety_reason="SEMANTIC_CONTEXT_GUARD")
            response = AssistantResponseV1(conversation_id=current.conversation_id,
                response_text=semantic_clarification(semantic_status, language.value), language=language,
                intent=intent.intent, status=GenerativeRuntimeStatus.BLOCKED, intent_contract=intent,
                response_type=AssistantResponseType.CONTEXT_EXPIRED if semantic_status.status == SemanticResolutionStatusV1.CONTEXT_EXPIRED else AssistantResponseType.SAFE_ERROR)
            current.last_response = response
            current.append_assistant_message(response.response_text)
            ASSISTANT_CONVERSATION_TURNS.labels(response.response_type.value).inc()
            return response, current
    # R15.7 composes only requests that are clearly multi-step/conditional.
    # Single-device and single-resource requests continue through their
    # frozen R15.5/R15.6 paths below.
    if workflow_gateway is not None and assistant_context is not None:
        from .workflows import _looks_like_workflow, run_workflow_turn
        if _looks_like_workflow(user_text) or (state is not None and state.pending_workflow_plan is not None):
            return run_workflow_turn(
                user_text,
                context=assistant_context,
                gateway=workflow_gateway,
                state=current,
                ttl_seconds=min(1800, max(60, config.max_conversation_age_seconds // 2)),
            )
    # Keep the frozen read-only graph available in an action-enabled
    # conversation.  Only an action intent (or a pending proposal receiving a
    # confirmation/cancel/modification reply) enters the R15.5 gateway.
    action_intent = classify_intent(user_text, current)
    if semantic_resolver is not None:
        # Resolve only references explicitly present in the typed intent. A
        # failed/ambiguous lookup blocks the turn instead of guessing.
        mutation = action_intent.intent in {
            AssistantIntentCategory.DEVICE_ACTION_REQUEST,
            AssistantIntentCategory.SCHEDULE_ACTION_REQUEST,
            AssistantIntentCategory.SCENE_ACTION_REQUEST,
        }
        semantic_results = []
        normalized_text = normalize_reference(user_text)
        contextual_markers = {
            "it", "that", "that one", "this", "this one", "hada", "hadi", "hadak",
            "the other one", "other", "first", "second", "last", "premiere", "première",
            "deuxieme", "deuxième", "louwla", "tani", "اللولة", "الأولى", "الثاني", "اللخرى",
        }
        if normalized_text in contextual_markers:
            latest_set = current.semantic_result_sets[-1] if current.semantic_result_sets else None
            entity_type = latest_set.entity_type if latest_set is not None else SemanticEntityTypeV1.DEVICE
            contextual = semantic_resolver.resolve_contextual_reference(user_text, entity_type, state=current)
            semantic_results.append(contextual)
            if contextual.status == SemanticResolutionStatusV1.RESOLVED:
                if entity_type == SemanticEntityTypeV1.DEVICE:
                    current.resolved_device_reference = contextual.resolved_safe_reference
                elif entity_type == SemanticEntityTypeV1.ROOM:
                    current.resolved_room_reference = contextual.resolved_safe_reference
                elif entity_type == SemanticEntityTypeV1.RECOMMENDATION:
                    current.resolved_recommendation_reference = contextual.resolved_safe_reference
                action_intent = classify_intent("device " + (contextual.resolved_safe_reference or ""), current)
        if action_intent.room_reference:
            semantic_results.append(semantic_resolver.resolve_room(action_intent.room_reference, state=current, mutation=mutation))
        room_ref = current.resolved_room_reference
        if action_intent.device_reference:
            semantic_results.append(semantic_resolver.resolve_device(action_intent.device_reference, room_reference=room_ref, state=current, mutation=mutation))
        for semantic_result in semantic_results:
            if semantic_result.status in {
                SemanticResolutionStatusV1.AMBIGUOUS,
                SemanticResolutionStatusV1.NOT_FOUND,
                SemanticResolutionStatusV1.CONTEXT_EXPIRED,
                SemanticResolutionStatusV1.UNAUTHORIZED,
                SemanticResolutionStatusV1.DOMAIN_UNSUPPORTED,
            }:
                resolution_requires_clarification = semantic_result.status in {
                    SemanticResolutionStatusV1.AMBIGUOUS,
                    SemanticResolutionStatusV1.CONTEXT_EXPIRED,
                } or (mutation and semantic_result.status == SemanticResolutionStatusV1.NOT_FOUND)
                semantic_message = semantic_clarification(semantic_result, action_intent.response_language.value)
                resolved_intent = action_intent
                if resolution_requires_clarification:
                    # The authoritative resolver, not the provider Boolean,
                    # determines whether an unresolved mutation needs a
                    # clarification. Keep the original intent category visible.
                    resolved_intent = action_intent.model_copy(update={
                        "needs_clarification": True,
                        "clarification_question": semantic_message,
                        "execution_allowed": False,
                    })
                response_type = AssistantResponseType.CLARIFICATION if semantic_result.status in {SemanticResolutionStatusV1.AMBIGUOUS, SemanticResolutionStatusV1.CONTEXT_EXPIRED} else AssistantResponseType.NOT_FOUND
                if semantic_result.status == SemanticResolutionStatusV1.UNAUTHORIZED:
                    response_type = AssistantResponseType.SAFE_ERROR
                response = AssistantResponseV1(conversation_id=current.conversation_id,
                    response_text=semantic_message,
                    language=resolved_intent.response_language, intent=resolved_intent.intent,
                    status=GenerativeRuntimeStatus.BLOCKED, intent_contract=resolved_intent,
                    response_type=response_type, requires_clarification=resolution_requires_clarification,
                    clarification_options=list(semantic_result.candidate_display_names or semantic_result.candidate_safe_references),
                    action_request_detected=mutation, action_execution_status="NOT_EXECUTED")
                current.last_response = response
                current.pending_clarification = response.response_text
                current.append_assistant_message(response.response_text)
                ASSISTANT_CONVERSATION_TURNS.labels(response.response_type.value).inc()
                return response, current
        if current.last_action_was_negated and mutation:
            response = AssistantResponseV1(conversation_id=current.conversation_id,
                response_text=semantic_clarification(SemanticResolutionResultV1(
                    entity_type=SemanticEntityTypeV1.DEVICE, original_reference=user_text[:300], normalized_reference=user_text[:300],
                    status=SemanticResolutionStatusV1.DOMAIN_UNSUPPORTED, clarification_required=True), action_intent.response_language.value),
                language=action_intent.response_language, intent=action_intent.intent,
                status=GenerativeRuntimeStatus.BLOCKED, intent_contract=action_intent,
                response_type=AssistantResponseType.ACTION_NOT_ENABLED, action_request_detected=True, action_execution_status="NOT_EXECUTED")
            current.last_response = response
            current.append_assistant_message(response.response_text)
            ASSISTANT_CONVERSATION_TURNS.labels(response.response_type.value).inc()
            return response, current
    # Never degrade a clearly multi-step request to the single-step R15.5 or
    # R15.6 handlers.  Callers must explicitly provide the R15.7 orchestrator
    # (otherwise the request is held, with no mutation).
    from .workflows import _looks_like_workflow
    if workflow_gateway is None and action_gateway is not None and _looks_like_workflow(user_text):
        blocked = AssistantIntentV1(
            intent=action_intent.intent,
            language=action_intent.language,
            response_language=action_intent.response_language,
            room_reference=action_intent.room_reference,
            device_reference=action_intent.device_reference,
            requested_action=action_intent.requested_action,
            confirmation_state=action_intent.confirmation_state,
            needs_clarification=True,
            clarification_question="This multi-step request needs the bounded workflow path.",
            safety_reason="R15.7_WORKFLOW_GATEWAY_REQUIRED",
        )
        response = AssistantResponseV1(
            conversation_id=current.conversation_id,
            response_text="I cannot safely run this multi-step request right now. Please try again later.",
            language=blocked.response_language,
            intent=blocked.intent,
            intent_contract=blocked,
            response_type=AssistantResponseType.SAFE_ERROR,
            status=GenerativeRuntimeStatus.BLOCKED,
            action_request_detected=True,
            action_execution_status="NOT_EXECUTED",
        )
        current.last_response = response
        return response, current
    has_pending_creation = bool(current.pending_schedule_proposal is not None or current.pending_scene_proposal is not None)
    has_creation_history = bool(any(
        any(marker in message.content.casefold() for marker in ("schedule", "planning", "programmation", "scene", "scène", "مشهد", "جدول"))
        for message in current.messages[-4:] if message.role == "user"
    ))
    pending_creation_command = has_pending_creation and any(marker in user_text.casefold() for marker in ("yes", "oui", "confirm", "نعم", "اه", "ah", "ok", "لا", "cancel", "annul", "mabghitch", "بدل", "change", "modify", "11:30"))
    if creation_gateway is not None and assistant_context is not None and (
        action_intent.intent in {AssistantIntentCategory.SCHEDULE_ACTION_REQUEST, AssistantIntentCategory.SCENE_ACTION_REQUEST}
        or pending_creation_command or (has_creation_history and action_intent.intent != AssistantIntentCategory.DEVICE_ACTION_REQUEST)
    ):
        from .creation import run_creation_turn
        return run_creation_turn(
            user_text,
            context=assistant_context,
            gateway=creation_gateway,
            state=current,
            proposal_ttl_seconds=min(1800, max(60, config.max_conversation_age_seconds // 2)),
        )
    has_pending_action = bool(current.pending_device_action is not None)
    if action_gateway is not None and assistant_context is not None and (
        action_intent.intent in {
            AssistantIntentCategory.DEVICE_ACTION_REQUEST,
            AssistantIntentCategory.SCHEDULE_ACTION_REQUEST,
            AssistantIntentCategory.SCENE_ACTION_REQUEST,
        } or has_pending_action
    ):
        from .actions import run_device_action_turn
        return run_device_action_turn(
            user_text,
            context=assistant_context,
            gateway=action_gateway,
            state=current,
            proposal_ttl_seconds=min(600, max(10, config.max_conversation_age_seconds // 60)),
        )
    now = datetime.now(timezone.utc)
    created_at = current.created_at if current.created_at.tzinfo is not None else current.created_at.replace(tzinfo=timezone.utc)
    if now - created_at > timedelta(seconds=config.max_conversation_age_seconds):
        language = current.language_profile if current.language_profile != LanguageProfileV1.UNKNOWN else detect_language(user_text)
        intent = AssistantIntentV1(intent=AssistantIntentCategory.UNKNOWN, language=language, response_language=language, safety_reason="CONVERSATION_CONTEXT_EXPIRED")
        response = AssistantResponseV1(
            conversation_id=current.conversation_id,
            response_text=_safe_text(intent, ToolResultV1(tool=AssistantToolName.GET_PROPERTY_SUMMARY, outcome="ASSISTANT_CONTEXT_EXPIRED")),
            language=language,
            intent=AssistantIntentCategory.UNKNOWN,
            status=GenerativeRuntimeStatus.BLOCKED,
            intent_contract=intent,
            response_type=AssistantResponseType.CONTEXT_EXPIRED,
            action_execution_status="NOT_EXECUTED",
        )
        current.last_response = response
        current.last_tool_result = None
        current.pending_confirmation = None
        current.pending_clarification = None
        ASSISTANT_CONTEXT_EXPIRED.inc()
        ASSISTANT_CONVERSATION_TURNS.labels(response.response_type.value).inc()
        return response, current
    if property_context_id is not None and not validate_property_context(current.model_dump(), property_context_id):
        # A stateful harness keeps the opaque context UUID internally after
        # the first turn; the caller may continue to identify the same
        # property by its authorized reference on later turns.
        allowed_contexts = {property_context_id}
        if assistant_context is not None:
            allowed_contexts.update({str(assistant_context.context_id), assistant_context.property_id})
        if current.property_context_id not in allowed_contexts:
            raise ValueError("PROPERTY_CONTEXT_MISMATCH")
    current.append_user_message(user_text)
    if assistant_context is not None:
        if assistant_context.property_id is not None and property_context_id is not None and property_context_id != assistant_context.property_id:
            raise ValueError("PROPERTY_CONTEXT_MISMATCH")
        if property_context_id is not None and assistant_context.property_id is None and property_context_id != str(assistant_context.context_id):
            raise ValueError("PROPERTY_CONTEXT_MISMATCH")
        if current.property_context_id is not None and current.property_context_id not in {str(assistant_context.context_id), assistant_context.property_id}:
            raise ValueError("PROPERTY_CONTEXT_MISMATCH")
        if current.property_context_id not in {str(assistant_context.context_id), assistant_context.property_id}:
            current.resolved_room_reference = None
            current.resolved_device_reference = None
            current.resolved_recommendation_reference = None
            current.recommendation_references = []
            current.last_explanation_evidence = None
            current.last_tool_result = None
        current.property_context_id = str(assistant_context.context_id)
        current.context_expires_at = assistant_context.expires_at
    graph = build_assistant_graph(provider, config, tool_client, assistant_context)
    result = graph.invoke({"state": current, "user_text": user_text, "step_count": 0, "tool_call_count": 0})
    response = result["response"]
    current.language_profile = response.language
    current.last_response = response
    current.pending_confirmation = response.pending_action
    current.pending_clarification = response.response_text if response.response_type == AssistantResponseType.CLARIFICATION else None
    if result.get("tool_result") is not None:
        current.last_tool_result = result["tool_result"].model_dump(mode="json")
        if result["tool_result"].outcome in {"ASSISTANT_CONTEXT_EXPIRED", "ASSISTANT_CONTEXT_REQUIRED"}:
            current.resolved_room_reference = None
            current.resolved_device_reference = None
            current.resolved_recommendation_reference = None
            current.recommendation_references = []
            current.last_explanation_evidence = None
        if result["tool_result"].outcome == "SUCCESS":
            data = result["tool_result"].data
            if response.intent == AssistantIntentCategory.DEVICE_QUERY:
                if response.intent_contract.room_reference:
                    current.resolved_room_reference = response.intent_contract.room_reference
                if response.intent_contract.device_reference:
                    current.resolved_device_reference = response.intent_contract.device_reference
                if isinstance(data, list):
                    rooms = {str(item.get("room")) for item in data if isinstance(item, dict) and item.get("room")}
                    if len(rooms) == 1:
                        current.resolved_room_reference = next(iter(rooms))
            if response.intent == AssistantIntentCategory.RECOMMENDATION_QUERY and isinstance(data, list):
                refs: list[str] = []
                for item in data[:10]:
                    if isinstance(item, dict):
                        ref = item.get("recommendation_reference") or item.get("recommendationReference") or item.get("reference")
                        if ref is not None and str(ref).strip():
                            refs.append(str(ref)[:160])
                current.recommendation_references = refs[:10]
                current.resolved_recommendation_reference = refs[0] if len(refs) == 1 else None
            if response.intent == AssistantIntentCategory.EXPLAIN_RECOMMENDATION:
                try:
                    current.last_explanation_evidence = validate_explanation_data(data).model_dump(mode="json")
                    current.resolved_recommendation_reference = response.intent_contract.recommendation_reference
                except (ValueError, TypeError):
                    current.last_explanation_evidence = None
    current.messages = current.messages[-config.max_conversation_messages:]
    current.append_assistant_message(response.response_text)
    current.messages = current.messages[-config.max_conversation_messages:]
    current.updated_at = datetime.now(timezone.utc)
    ASSISTANT_CONVERSATION_TURNS.labels(response.response_type.value).inc()
    return response, current


build_conversational_graph = build_assistant_graph

__all__ = ["build_assistant_graph", "build_conversational_graph", "run_assistant_turn"]
