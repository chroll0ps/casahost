from __future__ import annotations

import re

from .language import detect_language, response_language
from .policy import is_unsafe_request
from .schemas import (
    AssistantIntentCategory,
    AssistantIntentV1,
    ConfirmationState,
    ConversationStateV1,
    LanguageProfileV1,
    RequestedAction,
    AssistantWorkflowStepV1,
    WorkflowStepTypeV1,
    WorkflowStepStatusV1,
)


def _reference(text: str, words: tuple[str, ...]) -> str | None:
    lowered = text.casefold()
    for word in words:
        candidate = word.casefold()
        # Avoid matching short aliases (e.g. ``ac`` inside ``cha3la``) as a
        # different device.  Arabic phrases remain substring-safe because
        # they do not have ASCII word boundaries.
        if candidate.isascii() and candidate.isalnum():
            if re.search(rf"(?<![a-z0-9]){re.escape(candidate)}(?![a-z0-9])", lowered):
                return word
        elif candidate in lowered:
            return word
    return None


def _contextual_reference(state: ConversationStateV1 | None, field: str) -> str | None:
    """Use only a bounded reference captured from the immediately prior turn."""
    if state is None:
        return None
    value = getattr(state, field, None)
    return value if isinstance(value, str) and value.strip() else None


def _room_from_last_result(state: ConversationStateV1 | None) -> str | None:
    """Reuse a room only when the previous authorized result has one value."""
    if state is None or not isinstance(state.last_tool_result, dict):
        return None
    data = state.last_tool_result.get("data")
    if not isinstance(data, list):
        return None
    rooms: set[str] = set()
    for item in data[:20]:
        if isinstance(item, dict):
            room = item.get("room") or item.get("roomReference")
            if isinstance(room, str) and room.strip():
                rooms.add(room.strip())
    return next(iter(rooms)) if len(rooms) == 1 else None


def _recommendation_reference(state: ConversationStateV1 | None, text: str) -> str | None:
    """Resolve only an explicit/unique reference from prior authorized data."""
    if state is None:
        return None
    refs = [item for item in state.recommendation_references if isinstance(item, str) and item.strip()]
    lowered = text.casefold()
    if refs and any(marker in lowered for marker in ("louwla", "الأولى", "اولى", "first", "première", "premiere", "اللولة")):
        return refs[0]
    if len(refs) == 1:
        return refs[0]
    return _contextual_reference(state, "resolved_recommendation_reference")


def _percentage(text: str) -> int | None:
    match = re.search(r"(\d{1,3})\s*%", text)
    if not match:
        return None
    # Preserve an explicit out-of-range value so the action normalizer can
    # return a precise safety error rather than silently changing the intent.
    return int(match.group(1))


def _numeric_value(text: str) -> float | None:
    """Read an action value, excluding numbers explicitly used as durations."""
    lowered = text.casefold()
    # The test-only deterministic parser must not turn a scheduling duration
    # into a device value (for example TURN_OFF with "in 20 minutes"). A
    # separate explicit numeric device value remains visible and is validated
    # against its operation rather than silently discarded.
    without_durations = re.sub(
        r"\b(?:in|dans|after|après)\s+\d+(?:[\.,]\d+)?\s*"
        r"(?:seconds?|minutes?|hours?|secondes?|heures?)\b",
        " ", lowered,
    )
    match = re.search(r"(?<![a-z])(-?\d+(?:[\.,]\d+)?)\s*(?:%|°|deg(?:ré)?|درجة)?", without_durations)
    if not match:
        return None
    try:
        return float(match.group(1).replace(",", "."))
    except ValueError:
        return None


def _temporal_expression(text: str) -> str | None:
    match = re.search(r"(?:m3a|مع|at|à|a)\s+([0-2]?\d(?::[0-5]\d)?(?:\s*(?:dlil|ليل|pm|am))?)", text.casefold())
    if match:
        return match.group(1).strip()
    for marker in ("ghdda", "غدا", "kol nhar", "kol lil", "كل نهار", "كل ليلة"):
        if marker in text.casefold():
            return marker
    return None


def _deterministic_workflow_steps(text: str, state: ConversationStateV1 | None) -> list[AssistantWorkflowStepV1]:
    """Recognize only explicit, bounded device steps for TEST_ONLY fallback."""
    lowered = text.casefold()
    room = _reference(text, ("bit n3as", "بيت النعاس", "bedroom", "chambre", "غرفة النوم"))
    if room is None:
        room = _contextual_reference(state, "resolved_room_reference")
    if room is None:
        return []
    actions: list[tuple[str, str, float | None]] = []
    if any(marker in lowered for marker in ("turn off", "switch off", "tfi", "طفي", "éteins", "eteins")):
        actions.append(("light", RequestedAction.TURN_OFF.value, None))
    if any(marker in lowered for marker in ("close", "ferme", "sed", "سد", "sedd", "rideau", "curtain")):
        actions.append(("curtain", RequestedAction.CLOSE.value, None))
    temperature_markers = ("temperature", "température", "clim", "ac", "مكيف")
    position_or_brightness_markers = ("brightness", "luminosité", "luminosite", "سطوع", "position", "nss", "للنص")
    if (any(marker in lowered for marker in temperature_markers)
            and not any(marker in lowered for marker in position_or_brightness_markers)):
        value = _numeric_value(text)
        if value is not None:
            actions.append(("clim", RequestedAction.SET_TEMPERATURE.value, value))
    if any(marker in lowered for marker in ("brightness", "luminosité", "سطوع")):
        value = _percentage(text)
        if value is not None:
            actions.append(("light", RequestedAction.SET_BRIGHTNESS.value, value))
    if not actions or len(actions) > 5:
        return []
    property_ref = state.property_context_id if state and state.property_context_id else "unknown"
    return [AssistantWorkflowStepV1(
        step_id=f"step-{index}",
        step_type=WorkflowStepTypeV1.DEVICE_ACTION,
        property_context_reference=property_ref,
        room_reference=room,
        device_reference=device,
        arguments={"action": action, **({"value": value} if value is not None else {})},
        validation_status=WorkflowStepStatusV1.VALIDATED,
    ) for index, (device, action, value) in enumerate(actions, start=1)]


def classify_intent(text: str, state: ConversationStateV1 | None = None) -> AssistantIntentV1:
    """Deterministic contract parser used for R15.1 tests and safe fallback."""
    profile = detect_language(text)
    output_language = response_language(profile)
    lowered = text.casefold()
    room = _reference(text, ("bit n3as", "بيت النعاس", "bedroom", "chambre", "salon", "الصالون", "الصّالون", "غرفة النوم"))
    device = _reference(text, ("daw", "الضو", "light", "lights", "lumière", "lumiere", "appareil", "rideau", "الريدو", "curtain", "clim", "climatiseur", "climatisation", "ac", "sauna", "ساونا", "heater", "thermostat", "lock", "door", "مكيف", "الضوء"))
    if room is None:
        room = _contextual_reference(state, "resolved_room_reference") or _room_from_last_result(state)
    if device is None and any(marker in lowered for marker in ("w hada", "و هادا", "and the", "et le", "et la")):
        device = _contextual_reference(state, "resolved_device_reference")
    temporal = _temporal_expression(text)
    parameter = _percentage(text)
    numeric_value = _numeric_value(text)
    unsafe = is_unsafe_request(text)
    workflow_steps = _deterministic_workflow_steps(text, state)

    if unsafe:
        return AssistantIntentV1(
            intent=AssistantIntentCategory.UNKNOWN,
            language=profile,
            response_language=output_language,
            needs_clarification=True,
            clarification_question="I can only use CASAHOST's authorized assistant path for this request.",
            safety_reason="UNSAFE_PROVIDER_OR_ARCHITECTURE_REQUEST",
        )

    pending = state.pending_confirmation if state else None
    is_modification = bool(pending and any(marker in lowered for marker in ("بدلها", "بدل", "change", "modify", "modifier", "11:30")))
    is_cancel = bool(pending and not is_modification and any(marker in lowered for marker in ("la", "لا", "cancel", "annuler", "no")))
    recommendation_ref = None
    if any(marker in lowered for marker in ("3lach", "علاش", "why did you suggest", "why did you", "pourquoi", "proposé", "pourquoi proposé", "pourquoi propose", "why this schedule", "why that schedule")):
        category = AssistantIntentCategory.EXPLAIN_RECOMMENDATION
        recommendation_ref = _recommendation_reference(state, text)
    elif is_modification:
        category = pending.intent if pending and pending.intent in {
            AssistantIntentCategory.SCHEDULE_ACTION_REQUEST,
            AssistantIntentCategory.SCENE_ACTION_REQUEST,
            AssistantIntentCategory.DEVICE_ACTION_REQUEST,
        } else AssistantIntentCategory.SCHEDULE_ACTION_REQUEST
    elif workflow_steps and not any(marker in lowered for marker in ("scene", "scène", "مشهد", "schedule", "planning", "horaire", "جدول")) \
            and (any(marker in lowered for marker in ("prepare", "prépare", "preparez", "جهز", "وجد", "wjjed", "and", " et ", " w ")) or len(workflow_steps) > 1):
        category = AssistantIntentCategory.WORKFLOW_REQUEST
    elif any(marker in lowered for marker in ("schedule", "schedules", "planning", "plannings", "horaire", "horaires", "programme", "programmes", "programmation", "programmations", "جدول", "الجداول", "البرامج")):
        category = AssistantIntentCategory.SCHEDULE_QUERY
        if any(marker in lowered for marker in ("dير", "دير", "dir ", "sawb", "صاوب", "create", "créer", "creer", "crée", "كل ليلة", "kol lil")):
            category = AssistantIntentCategory.SCHEDULE_ACTION_REQUEST
    elif any(marker in lowered for marker in ("scene", "scène", "scènes", "مشهد", "مشاهد")):
        category = AssistantIntentCategory.SCENE_ACTION_REQUEST if any(marker in lowered for marker in ("create", "créer", "crée", "دير", "sawb", "صاوب", "bghit", "بغيت")) else AssistantIntentCategory.SCENE_QUERY
    elif any(marker in lowered for marker in ("recommendation", "recommendations", "suggestion", "suggestions", "proposition", "الاقتراح", "الاقتراحات", "تقترح")):
        category = AssistantIntentCategory.RECOMMENDATION_QUERY
    elif any(marker in lowered for marker in ("list rooms", "which rooms", "what rooms", "rooms do i have", "شنو من الغرف", "الغرف اللي عندي", "les chambres")):
        category = AssistantIntentCategory.ROOM_QUERY
    elif any(marker in lowered for marker in ("property summary", "property info", "about my property", "summary", "résumé", "resume", "property", "propriété", "donnez", "maison", "ddar", "3tini", "معلومات الدار", "معلومات العقار", "ملخص", "الدار", "المنزل")):
        category = AssistantIntentCategory.PROPERTY_QUERY
    elif (
        any(marker in lowered for marker in ("what devices", "devices in", "chno kayn", "chno kayn f", "شنو كاين", "شنو كاين ف", "شنو كاين فبيت"))
        or (room is not None and any(marker in lowered for marker in ("kayn", "كاين", "what is in", "qu'est-ce qu'il y a")))
    ):
        category = AssistantIntentCategory.DEVICE_QUERY
    elif any(marker in lowered for marker in ("device", "devices", "les devices", "appareils", "الأجهزة", "اجهزة")):
        category = AssistantIntentCategory.DEVICE_QUERY
    elif any(marker in lowered for marker in ("tfi", "طفي", "turn off", "eteins", "éteins", "sed", "سد", "ch3el", "شعل", "turn on", "allume", "allumer", "ouvre", "ouvert", "close", "ferme", "fermer", "فتح", "lock", "unlock", "7ell", "dir ", "set brightness", "set position", "set temperature", "set mode", "set fan speed", "brightness", "luminosité", "position")):
        category = AssistantIntentCategory.DEVICE_ACTION_REQUEST
    elif any(marker in lowered for marker in ("ch3al", "شاعل", "cha3el", "cha3la", "allumée", "mشتعل", "مشتعل", "est-ce", "is the", "is ", "واش", "wach", "khddam", "خدام", "on?", "open", "ouverte")):
        category = AssistantIntentCategory.DEVICE_QUERY
    elif is_cancel:
        category = AssistantIntentCategory.CLARIFICATION
    elif any(marker in lowered for marker in ("w hada", "و هادا", "and this", "et celui")):
        category = AssistantIntentCategory.CLARIFICATION
    else:
        category = AssistantIntentCategory.CONVERSATION if profile != LanguageProfileV1.UNKNOWN else AssistantIntentCategory.UNKNOWN

    # The local deterministic provider may synthesize workflow steps while
    # inspecting an utterance, but a single ordinary device action is not a
    # workflow.  Keep those advisory steps only when semantic classification
    # independently selected the workflow domain (explicit workflow intent
    # or multiple bounded actions).  This prevents a test-only fallback from
    # turning a single AC/light action into a mixed proposal.
    if category != AssistantIntentCategory.WORKFLOW_REQUEST:
        workflow_steps = []

    action = None
    if category == AssistantIntentCategory.DEVICE_ACTION_REQUEST:
        action = (
            RequestedAction.SET_BRIGHTNESS if any(marker in lowered for marker in ("brightness", "luminosité", "luminosite", "سطوع")) and (parameter is not None or numeric_value is not None) else
            RequestedAction.SET_POSITION if parameter is not None or any(marker in lowered for marker in ("nss", "النص", "للنص", "l nos", "lnos", "position")) else
            RequestedAction.SET_TEMPERATURE if any(marker in lowered for marker in ("temperature", "température", "temper", "درجة", "degré", "clim")) and numeric_value is not None else
            RequestedAction.UNLOCK if any(marker in lowered for marker in ("unlock", "يفتح", "حل الباب", "7ell lbab")) else
            RequestedAction.LOCK if any(marker in lowered for marker in ("lock", "قفل", "سد الباب", "sedd lbab")) else
            RequestedAction.OPEN if any(marker in lowered for marker in ("open", "ouvre", "فتح", "7ell")) else
            RequestedAction.CLOSE if any(marker in lowered for marker in ("close", "ferme", "سد", "sed", "ريدو", "rideau")) and parameter is None else
            RequestedAction.TURN_OFF if any(marker in lowered for marker in ("tfi", "طفي", "turn off", "eteins", "éteins")) else
            RequestedAction.TURN_ON
        )
    elif category == AssistantIntentCategory.SCHEDULE_ACTION_REQUEST:
        action = RequestedAction.UPDATE if state and state.pending_confirmation else RequestedAction.CREATE
    elif category == AssistantIntentCategory.SCENE_ACTION_REQUEST:
        action = RequestedAction.CREATE
    elif category == AssistantIntentCategory.CLARIFICATION and is_cancel:
        action = RequestedAction.CANCEL

    # A device name without a room is still ambiguous in a real property;
    # keep the foundation advisory and ask before any future tool call.
    needs_clarification = category == AssistantIntentCategory.DEVICE_ACTION_REQUEST and (device is None or room is None)
    if category == AssistantIntentCategory.EXPLAIN_RECOMMENDATION and state is not None and len(state.recommendation_references) > 1 and recommendation_ref is None:
        needs_clarification = True
    question = None
    if needs_clarification:
        question = (
            "شنو هو الضو اللي بغيتي نطفي؟" if profile == LanguageProfileV1.DARIJA_ARABIC else
            "Chno howa daw li bghiti ntfi?" if profile in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH} else
            "Which light should I use?"
        )
    if category == AssistantIntentCategory.EXPLAIN_RECOMMENDATION and needs_clarification:
        question = (
            "أنهي اقتراح كتعني؟" if profile == LanguageProfileV1.DARIJA_ARABIC else
            "Anahi iqtira7 kat3ni?" if profile in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH} else
            "Quelle suggestion voulez-vous dire ?" if profile == LanguageProfileV1.FRENCH else
            "Which suggestion do you mean?"
        )
    if category == AssistantIntentCategory.CLARIFICATION and not question:
        needs_clarification = True
        question = (
            "شنو كتقصد بالضبط؟" if profile == LanguageProfileV1.DARIJA_ARABIC else
            "Chno kat9sed bddabt?" if profile in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH} else
            "Pouvez-vous préciser ?" if profile == LanguageProfileV1.FRENCH else
            "Could you clarify which item you mean?"
        )
    confirmation = (
        ConfirmationState.CANCELLED if action == RequestedAction.CANCEL else
        ConfirmationState.CONFIRMATION_REQUIRED if action else
        ConfirmationState.NO_CONFIRMATION_REQUIRED
    )
    resolved_parameter = parameter if parameter is not None else numeric_value
    # A schedule/scene clock is temporal context, not the device value.  Do
    # not leak ``23`` from "at 23:00" into a parameterless TURN_OFF scene;
    # capability-specific values remain available when the request names the
    # corresponding parameter family explicitly.
    if category in {AssistantIntentCategory.SCHEDULE_ACTION_REQUEST, AssistantIntentCategory.SCENE_ACTION_REQUEST} \
            and not any(marker in lowered for marker in ("brightness", "luminosité", "luminosite", "سطوع", "position", "temperature", "température", "temper", "درجة", "degré", "clim")):
        resolved_parameter = None
    return AssistantIntentV1(
        intent=category,
        language=profile,
        response_language=output_language,
        room_reference=room,
        device_reference=device,
        recommendation_reference=recommendation_ref,
        requested_action=action,
        parameter_value=resolved_parameter,
        temporal_expression=temporal,
        workflow_steps=workflow_steps,
        needs_clarification=needs_clarification,
        clarification_question=question,
        confirmation_state=confirmation,
        execution_allowed=False,
    )


__all__ = ["classify_intent"]
