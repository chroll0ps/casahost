"""R15.6 conversational schedule/scene creation boundary.

The Python side only creates typed, expiring proposals.  A proposal is inert
until the Owner confirms it and an authenticated Spring adapter revalidates
the property, devices, capabilities and duplicate semantics.  The
DeterministicCreationGateway is TEST_ONLY and never touches a database or
MQTT; it makes the complete lifecycle deterministic for contract tests.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from enum import StrEnum
from threading import RLock
from typing import Any, Protocol
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, SecretStr

from ..api.metrics import (
    ASSISTANT_CREATION_CLARIFICATIONS,
    ASSISTANT_CREATION_IDEMPOTENT_REPLAYS,
    ASSISTANT_SCENE_CREATION_FAILURES,
    ASSISTANT_SCENE_CREATIONS,
    ASSISTANT_SCENE_PROPOSALS,
    ASSISTANT_SCHEDULE_CREATION_FAILURES,
    ASSISTANT_SCHEDULE_CREATIONS,
    ASSISTANT_SCHEDULE_PROPOSALS,
)
from ..api.tracing import inject_trace_context, span
from .intent import classify_intent
from .language import detect_language
from .schemas import (
    AssistantIntentCategory,
    AssistantResponseType,
    AssistantResponseV1,
    AssistantScheduleCreationResultV1,
    AssistantScheduleProposalV1,
    AssistantSceneActionProposalV1,
    AssistantSceneCreationResultV1,
    AssistantSceneProposalV1,
    ConfirmationState,
    ConversationStateV1,
    CreationProposalStatus,
    CreationResultStatus,
    LanguageProfileV1,
    RequestedAction,
    ScheduleRecurrenceV1,
    TemporalSpecificationV1,
)
from .tools import AssistantToolContextV1, _camelize


CREATION_POLICY_VERSION = "conversational_creation_policy_v1"
CREATION_API_VERSION = "r15.6"


class AssistantMutationToolName(StrEnum):
    """Explicit R15.5/R15.6 mutation allowlist (no generic tool dispatch)."""
    EXECUTE_DEVICE_ACTION = "execute_device_action"
    CREATE_SCHEDULE_FROM_PROPOSAL = "create_schedule_from_proposal"
    CREATE_SCENE_FROM_PROPOSAL = "create_scene_from_proposal"


MUTATION_TOOLS = frozenset({
    AssistantMutationToolName.EXECUTE_DEVICE_ACTION,
    AssistantMutationToolName.CREATE_SCHEDULE_FROM_PROPOSAL,
    AssistantMutationToolName.CREATE_SCENE_FROM_PROPOSAL,
})


def require_mutation_tool(name: str) -> str:
    if name not in MUTATION_TOOLS:
        raise CreationGatewayError("UNKNOWN_ASSISTANT_MUTATION_TOOL")
    return name


class CreationGatewayError(RuntimeError):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class CreationProposalOutcome:
    outcome: str
    schedule: AssistantScheduleProposalV1 | None = None
    scene: AssistantSceneProposalV1 | None = None
    candidates: list[str] | None = None
    message: str | None = None


class CreationGateway(Protocol):
    def propose_schedule(self, proposal: AssistantScheduleProposalV1, context: AssistantToolContextV1) -> CreationProposalOutcome: ...
    def confirm_schedule(self, proposal_id: UUID, context: AssistantToolContextV1) -> AssistantScheduleCreationResultV1: ...
    def cancel_schedule(self, proposal_id: UUID, context: AssistantToolContextV1) -> str: ...
    def propose_scene(self, proposal: AssistantSceneProposalV1, context: AssistantToolContextV1) -> CreationProposalOutcome: ...
    def confirm_scene(self, proposal_id: UUID, context: AssistantToolContextV1) -> AssistantSceneCreationResultV1: ...
    def cancel_scene(self, proposal_id: UUID, context: AssistantToolContextV1) -> str: ...


def _norm(value: Any) -> str:
    return re.sub(r"[^a-z0-9\u0600-\u06ff]", "", str(value or "").casefold())


def _confirmation(text: str) -> bool:
    return _norm(text) in {"yes", "y", "oui", "نعم", "اه", "آه", "ah", "ok", "okay", "confirm", "أكد", "موافق"} or any(
        marker in text.casefold() for marker in ("yes create", "oui crée", "oui cree", "نعم صاوب", "ah sweb")
    )


def _cancellation(text: str) -> bool:
    return _norm(text) in {"no", "non", "لا", "la", "cancel", "annule", "annuler", "mabghitch", "ما بغيتش"}


def _time_value(text: str, *, recurrence: ScheduleRecurrenceV1 | None) -> tuple[time | None, bool]:
    """Return (time, ambiguous). Bare ``m3a 11`` is intentionally ambiguous."""
    lowered = text.casefold()
    match = re.search(r"(?:m3a|مع|at|à|a)\s*([0-2]?\d)(?:[:h]([0-5]\d))?\s*(dlil|ليل|pm|am|sba7|الصباح|matin|soir)?", lowered)
    if not match:
        match = re.search(r"\b([01]?\d|2[0-3])[:h]([0-5]\d)\b", lowered)
    if not match:
        match = re.search(r"\b([01]?\d|2[0-3])\s*(dlil|ليل|pm|am|sba7|الصباح|matin|soir)\b", lowered)
    if not match:
        return None, False
    hour = int(match.group(1)); second = match.group(2) or ""; minute = int(second) if second.isdigit() else 0; suffix_group = match.group(3) if (match.lastindex or 0) >= 3 else None; suffix = (suffix_group or (second if not second.isdigit() else "")).casefold()
    if hour > 23 or minute > 59:
        return None, True
    evening = suffix in {"dlil", "ليل", "pm", "soir"} or any(m in lowered for m in ("kol lil", "كل ليلة", "every night", "tous les soirs"))
    morning = suffix in {"am", "sba7", "الصباح", "matin"} or any(m in lowered for m in ("kol sba7", "كل صباح", "every morning"))
    explicit_minutes = bool(re.search(r"\d\s*[:h]\s*\d", lowered))
    if not suffix and hour <= 12 and not evening and not morning and not explicit_minutes:
        return None, True
    if evening and 1 <= hour <= 12: hour += 12
    return time(hour, minute), False


def _recurrence(text: str) -> ScheduleRecurrenceV1 | None:
    lowered = text.casefold()
    if any(m in lowered for m in ("ghdda", "غدا", "tomorrow", "demain")):
        return ScheduleRecurrenceV1.ONCE
    if any(m in lowered for m in ("kol lil", "كل ليلة", "kol nhar", "كل نهار", "every day", "every night", "tous les jours", "tous les soirs")):
        return ScheduleRecurrenceV1.DAILY
    if any(m in lowered for m in ("mn tnine l jem3a", "du lundi au vendredi", "weekdays", "lundi à vendredi", "lundi au vendredi")):
        return ScheduleRecurrenceV1.WEEKDAYS
    if any(m in lowered for m in ("weekends", "le weekend", "الويكاند")):
        return ScheduleRecurrenceV1.WEEKENDS
    return None


def _action(text: str) -> RequestedAction | None:
    lowered = text.casefold()
    if any(m in lowered for m in ("tfi", "طفي", "turn off", "éteins", "eteins", "ytfaa", "يطفي")): return RequestedAction.TURN_OFF
    if any(m in lowered for m in ("ch3el", "شعل", "turn on", "allume", "ych3el", "يشعل")): return RequestedAction.TURN_ON
    if any(m in lowered for m in ("sed", "سد", "close", "ferme", "tsed", "تسد", "تسالي", "اغلق", "أغلق")): return RequestedAction.CLOSE
    if any(m in lowered for m in ("open", "ouvre", "فتح")): return RequestedAction.OPEN
    return None


def _references(text: str) -> tuple[str | None, str | None]:
    lowered = text.casefold()
    room = next((v for v in ("bit n3as", "بيت النعاس", "bedroom", "chambre", "salon", "الصالون", "living room", "living") if v.casefold() in lowered), None)
    device = next((v for v in ("daw", "الضو", "light", "lumière", "lumiere", "clim", "climatiseur", "ac", "rideau", "ريدو", "curtain") if v.casefold() in lowered), None)
    return room, device


def parse_schedule_proposal(text: str, *, state: ConversationStateV1, context: AssistantToolContextV1, property_timezone: str = "Africa/Casablanca", ttl_seconds: int = 600) -> tuple[AssistantScheduleProposalV1 | None, str | None, bool]:
    """Parse only bounded conversational fields; returns proposal, missing field, ambiguity."""
    previous = state.pending_schedule_proposal
    history = " ".join(message.content for message in state.messages[-6:] if message.role == "user")
    combined = f"{history} {text}".strip()
    current_room, current_device = _references(text)
    history_room, history_device = _references(history)
    room, device = current_room or history_room, current_device or history_device
    if previous:
        room = room or previous.room_reference
        device = device or previous.device_reference
    recurrence = _recurrence(text) or _recurrence(history) or (previous.temporal.recurrence_type if previous else None)
    parsed_time, ambiguous_time = _time_value(text, recurrence=recurrence)
    if parsed_time is None and not ambiguous_time:
        parsed_time, ambiguous_time = _time_value(history, recurrence=recurrence)
    local_time = parsed_time or (previous.temporal.local_time if previous and not ambiguous_time else None)
    action = _action(combined) or (previous.normalized_action if previous else None)
    if previous and _cancellation(text):
        return previous, None, False
    for field, value in (("target", room and device), ("action", action), ("time", local_time), ("recurrence", recurrence)):
        if not value:
            return None, field, ambiguous_time if field == "time" else False
    start_date = date.today()
    if recurrence == ScheduleRecurrenceV1.ONCE and any(m in combined.casefold() for m in ("ghdda", "غدا", "tomorrow", "demain")):
        start_date += timedelta(days=1)
    temporal = TemporalSpecificationV1(recurrence_type=recurrence, local_time=local_time, timezone=property_timezone, start_date=start_date, days_of_week=[] if recurrence != ScheduleRecurrenceV1.CUSTOM_DAYS else [], source_expression=text[:160])
    proposal = AssistantScheduleProposalV1(
        proposal_id=previous.proposal_id if previous else UUID(int=0),
        conversation_id=state.conversation_id,
        property_context_reference=str(context.context_id),
        display_name=(previous.display_name if previous else f"Assistant schedule — {device}"),
        scene_reference=previous.scene_reference if previous else None,
        room_reference=room or "",
        device_reference=device or "",
        capability=action.value,
        normalized_action=action,
        normalized_value=None,
        temporal=temporal,
        enabled_on_create=True,
        confirmation_state=ConfirmationState.CONFIRMATION_REQUIRED,
        status=CreationProposalStatus.PROPOSED,
        expires_at=datetime.now(timezone.utc) + timedelta(seconds=max(60, min(ttl_seconds, 1800))),
        proposal_version=(previous.proposal_version + 1 if previous else 1),
        correlation_id=context.context_id.hex,
    )
    return proposal, None, False


def parse_scene_proposal(text: str, *, state: ConversationStateV1, context: AssistantToolContextV1, ttl_seconds: int = 600) -> tuple[AssistantSceneProposalV1 | None, str | None]:
    previous = state.pending_scene_proposal
    full_room, _ = _references(text)
    name_match = re.search(r"(?:scene|scène|مشهد)(?:\s+(?:dyal|de|of|ديال))?\s+([\wÀ-ÿ\u0600-\u06ff -]{2,40})", text, re.I)
    name = ("Bedtime" if "bedtime" in text.casefold() else "Movie time" if "movie time" in text.casefold() else name_match.group(1).strip(" .,:;") if name_match else (previous.display_name if previous else ""))
    if not name or name.casefold() in {"katfi", "that", "bedtime tfi daw"}:
        name = "Bedtime" if "bedtime" in text.casefold() else name
    # Split common conjunctions while retaining action phrases.
    chunks = re.split(r"\s+(?:w|و|and|et)\s+|[,;]\s*", text, flags=re.I)
    actions: list[AssistantSceneActionProposalV1] = []
    for chunk in chunks:
        action = _action(chunk)
        room, device = _references(chunk)
        if action and device:
            actions.append(AssistantSceneActionProposalV1(execution_order=len(actions) + 1, room_reference=room or full_room or (previous.actions[0].room_reference if previous and previous.actions else ""), device_reference=device, capability=action.value, normalized_action=action, normalized_value=None))
    if not actions and previous:
        actions = previous.actions
    if not name:
        return None, "name"
    if not actions:
        return None, "actions"
    if any(not action.room_reference for action in actions):
        return None, "room"
    return AssistantSceneProposalV1(
        proposal_id=previous.proposal_id if previous else UUID(int=0), conversation_id=state.conversation_id,
        property_context_reference=str(context.context_id), display_name=name[:120], actions=actions,
        confirmation_state=ConfirmationState.CONFIRMATION_REQUIRED, status=CreationProposalStatus.PROPOSED,
        expires_at=datetime.now(timezone.utc) + timedelta(seconds=max(60, min(ttl_seconds, 1800))),
        proposal_version=(previous.proposal_version + 1 if previous else 1), correlation_id=context.context_id.hex,
    ), None


def _proposal_id(proposal: Any) -> UUID:
    # UUID(int=0) is used by parsing only; gateways assign a stable ID once.
    if proposal.proposal_id.int == 0:
        return uuid4()
    return proposal.proposal_id


def _copy_with_id(proposal: Any) -> Any:
    return proposal.model_copy(update={"proposal_id": _proposal_id(proposal)})


def _render(lang: LanguageProfileV1, kind: str, **values: Any) -> str:
    if kind == "schedule_confirm":
        device, room, local, recurrence, zone = values["device"], values["room"], values["local"], values["recurrence"], values["zone"]
        if lang == LanguageProfileV1.DARIJA_ARABIC: return f"غادي نصاوب schedule كي{('طفي' if values['action']==RequestedAction.TURN_OFF else 'شعل')} {device} ديال {room} {recurrence} مع {local} بتوقيت الدار. نأكد؟"
        if lang in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH}: return f"Ghadi nsawb schedule bach {('ytfaa' if values['action']==RequestedAction.TURN_OFF else 'ych3el')} {device} dyal {room} {recurrence} m3a {local} b توقيت ddar. N2ekdo?"
        if lang == LanguageProfileV1.FRENCH: return f"Je vais créer une programmation pour {('éteindre' if values['action']==RequestedAction.TURN_OFF else 'allumer')} {device} dans {room} {recurrence} à {local} ({zone}). Confirmez ?"
        if lang == LanguageProfileV1.ARABIC: return f"سأنشئ جدولاً لـ{('إطفاء' if values['action']==RequestedAction.TURN_OFF else 'تشغيل')} {device} في {room} {recurrence} عند {local} بتوقيت العقار. هل تؤكد؟"
        return f"I will create a schedule to {('turn off' if values['action']==RequestedAction.TURN_OFF else 'turn on')} {device} in {room} {recurrence} at {local} ({zone}). Confirm?"
    if kind == "scene_confirm":
        name = values["name"]; count = values["count"]
        if lang == LanguageProfileV1.DARIJA_ARABIC: return f"غادي نصاوب scene سميتها {name} فيها {count} ديال الأفعال. نأكد؟"
        if lang in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH}: return f"Ghadi nsawb scene smitha {name} فيها {count} actions. N2ekdo?"
        if lang == LanguageProfileV1.FRENCH: return f"Je vais créer la scène « {name} » avec {count} actions. Confirmez ?"
        return f"I will create the {name} scene with {count} actions. Confirm?"
    if kind == "cancel":
        return {LanguageProfileV1.DARIJA_ARABIC: "تلغى الطلب وما تصاوب والو.", LanguageProfileV1.DARIJA_LATIN: "Tlagha الطلب, ma tsawb walo.", LanguageProfileV1.FRENCH: "La proposition est annulée.", LanguageProfileV1.ARABIC: "تم إلغاء الاقتراح.", LanguageProfileV1.ENGLISH: "The proposal was cancelled."}.get(lang, "The proposal was cancelled.")
    if kind == "missing":
        labels = {"target": "الجهاز والغرفة", "action": "الفعل", "time": "الوقت", "recurrence": "التكرار", "name": "اسم المشهد", "actions": "الأفعال"}
        if lang == LanguageProfileV1.DARIJA_ARABIC: return f"خصني نعرف {labels.get(values['field'], values['field'])} قبل ما نصاوب الاقتراح."
        if lang in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH}: return f"Khasni n3ref {values['field']} 9bel ma nsawb l'proposal."
        if lang == LanguageProfileV1.FRENCH: return f"J’ai besoin de {values['field']} avant de préparer la proposition."
        return f"I need the {values['field']} before preparing the proposal."
    if kind == "created":
        ref = values.get("reference", "")
        if lang == LanguageProfileV1.DARIJA_ARABIC: return f"تصاوب {values['label']} بنجاح. المرجع {ref}."
        if lang in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH}: return f"{values['label']} tsawb b najah. Reference {ref}."
        if lang == LanguageProfileV1.FRENCH: return f"{values['label']} a été créé avec succès. Référence {ref}."
        return f"{values['label']} was created successfully. Reference {ref}."
    return ""


def _response(text: str, intent: Any, state: ConversationStateV1, response_type: AssistantResponseType, **kwargs: Any) -> AssistantResponseV1:
    response = AssistantResponseV1(conversation_id=state.conversation_id, response_text=text, language=intent.response_language, intent=intent.intent, intent_contract=intent, response_type=response_type, action_request_detected=True, action_execution_status=kwargs.pop("execution_status", "NOT_EXECUTED"), **kwargs)
    return response


def run_creation_turn(user_text: str, *, context: AssistantToolContextV1, gateway: CreationGateway, state: ConversationStateV1 | None = None, property_timezone: str = "Africa/Casablanca", proposal_ttl_seconds: int = 600) -> tuple[AssistantResponseV1, ConversationStateV1]:
    current = state or ConversationStateV1(property_context_id=str(context.context_id))
    if current.property_context_id is None:
        current.property_context_id = str(context.context_id)
    elif current.property_context_id not in {str(context.context_id), context.property_id}:
        raise ValueError("PROPERTY_CONTEXT_MISMATCH")
    intent = classify_intent(user_text, current)
    lang = detect_language(user_text)
    current.append_user_message(user_text)
    if context.is_expired():
        response = _response("Assistant context expired.", intent, current, AssistantResponseType.CONTEXT_EXPIRED, status="BLOCKED")
        current.last_response = response; return response, current
    pending_schedule = current.pending_schedule_proposal
    pending_scene = current.pending_scene_proposal
    if not pending_schedule and not pending_scene and _confirmation(user_text):
        if current.last_schedule_creation_result is not None:
            result = current.last_schedule_creation_result
            response = _response(_render(lang, "created", label="schedule", reference=result.resource_reference or ""), intent, current, AssistantResponseType.ANSWER, execution_status=CreationResultStatus.ALREADY_CREATED.value, schedule_creation_result=result)
            current.last_response = response; current.append_assistant_message(response.response_text); return response, current
        if current.last_scene_creation_result is not None:
            result = current.last_scene_creation_result
            response = _response(_render(lang, "created", label="scene", reference=result.resource_reference or ""), intent, current, AssistantResponseType.ANSWER, execution_status=CreationResultStatus.ALREADY_CREATED.value, scene_creation_result=result)
            current.last_response = response; current.append_assistant_message(response.response_text); return response, current
    if intent.intent not in {AssistantIntentCategory.SCHEDULE_ACTION_REQUEST, AssistantIntentCategory.SCENE_ACTION_REQUEST}:
        prior_text = " ".join(message.content.casefold() for message in current.messages[-6:] if message.role == "user")
        if any(marker in prior_text for marker in ("schedule", "planning", "programmation", "جدول")):
            intent = intent.model_copy(update={"intent": AssistantIntentCategory.SCHEDULE_ACTION_REQUEST, "requested_action": RequestedAction.CREATE})
        elif any(marker in prior_text for marker in ("scene", "scène", "مشهد")):
            intent = intent.model_copy(update={"intent": AssistantIntentCategory.SCENE_ACTION_REQUEST, "requested_action": RequestedAction.CREATE})
    if pending_schedule or pending_scene:
        pending = pending_schedule or pending_scene
        if _cancellation(user_text):
            try:
                status = gateway.cancel_schedule(pending.proposal_id, context) if pending_schedule else gateway.cancel_scene(pending.proposal_id, context)
            except CreationGatewayError as error:
                status = error.code
            current.pending_schedule_proposal = None; current.pending_scene_proposal = None
            response = _response(_render(lang, "cancel"), intent, current, AssistantResponseType.ANSWER, execution_status=status)
            current.last_response = response; current.append_assistant_message(response.response_text); return response, current
        if _confirmation(user_text):
            try:
                if pending_schedule:
                    with span("casahost.generative.creation", {"operation": "confirm", "kind": "schedule"}):
                        result = gateway.confirm_schedule(pending.proposal_id, context)
                    current.last_schedule_creation_result = result
                    label = "schedule"; text = _render(lang, "created", label=label, reference=result.resource_reference or "") if result.status in {CreationResultStatus.CREATED, CreationResultStatus.ALREADY_CREATED} else "Schedule could not be created safely."
                    response = _response(text, intent, current, AssistantResponseType.ANSWER, execution_status=result.status.value, schedule_creation_result=result)
                else:
                    with span("casahost.generative.creation", {"operation": "confirm", "kind": "scene"}):
                        result = gateway.confirm_scene(pending.proposal_id, context)
                    current.last_scene_creation_result = result
                    label = "scene"; text = _render(lang, "created", label=label, reference=result.resource_reference or "") if result.status in {CreationResultStatus.CREATED, CreationResultStatus.ALREADY_CREATED} else "Scene could not be created safely."
                    response = _response(text, intent, current, AssistantResponseType.ANSWER, execution_status=result.status.value, scene_creation_result=result)
                if result.status in {CreationResultStatus.CREATED, CreationResultStatus.ALREADY_CREATED}: current.pending_schedule_proposal = None; current.pending_scene_proposal = None
            except CreationGatewayError:
                response = _response("I could not create that safely. Please try again.", intent, current, AssistantResponseType.UNAVAILABLE, status="BLOCKED")
            current.last_response = response; current.append_assistant_message(response.response_text); return response, current
        # A non-confirmation turn revises the proposal, never mutates it.
    if intent.intent == AssistantIntentCategory.SCHEDULE_ACTION_REQUEST:
        proposal, missing, ambiguous = parse_schedule_proposal(user_text, state=current, context=context, property_timezone=property_timezone, ttl_seconds=proposal_ttl_seconds)
        if missing:
            ASSISTANT_CREATION_CLARIFICATIONS.labels("schedule").inc()
            text = _render(lang, "missing", field=missing) if not ambiguous else _render(lang, "missing", field="time (AM/PM clarification)")
            response = _response(text, intent, current, AssistantResponseType.CLARIFICATION)
        elif proposal:
            proposal = _copy_with_id(proposal)
            with span("casahost.generative.creation", {"operation": "proposal", "kind": "schedule"}):
                outcome = gateway.propose_schedule(proposal, context)
            if outcome.outcome == "AMBIGUOUS": response = _response(outcome.message or "Which device do you mean?", intent, current, AssistantResponseType.CLARIFICATION, clarification_options=outcome.candidates or [])
            elif outcome.outcome != "PROPOSED" or outcome.schedule is None: response = _response(outcome.message or "I could not prepare that schedule safely.", intent, current, AssistantResponseType.SAFE_ERROR, status="BLOCKED")
            else:
                current.pending_schedule_proposal = outcome.schedule; current.pending_scene_proposal = None
                p = outcome.schedule
                recurrence = {ScheduleRecurrenceV1.DAILY: "every day", ScheduleRecurrenceV1.WEEKDAYS: "weekdays", ScheduleRecurrenceV1.WEEKENDS: "weekends", ScheduleRecurrenceV1.ONCE: "once", ScheduleRecurrenceV1.CUSTOM_DAYS: "on selected days"}[p.temporal.recurrence_type]
                text = _render(lang, "schedule_confirm", device=p.device_reference, room=p.room_reference, local=p.temporal.local_time.strftime("%H:%M"), recurrence=recurrence, zone=p.temporal.timezone, action=p.normalized_action)
                response = _response(text, intent, current, AssistantResponseType.CLARIFICATION, requires_clarification=True, schedule_proposal=p)
        else: response = _response("I could not prepare that schedule safely.", intent, current, AssistantResponseType.SAFE_ERROR, status="BLOCKED")
        current.last_response = response; current.append_assistant_message(response.response_text); return response, current
    if intent.intent == AssistantIntentCategory.SCENE_ACTION_REQUEST:
        proposal, missing = parse_scene_proposal(user_text, state=current, context=context, ttl_seconds=proposal_ttl_seconds)
        if missing:
            ASSISTANT_CREATION_CLARIFICATIONS.labels("scene").inc(); response = _response(_render(lang, "missing", field=missing), intent, current, AssistantResponseType.CLARIFICATION)
        else:
            proposal = _copy_with_id(proposal)
            with span("casahost.generative.creation", {"operation": "proposal", "kind": "scene"}):
                outcome = gateway.propose_scene(proposal, context)
            if outcome.outcome == "AMBIGUOUS": response = _response(outcome.message or "Which device do you mean?", intent, current, AssistantResponseType.CLARIFICATION, clarification_options=outcome.candidates or [])
            elif outcome.outcome != "PROPOSED" or outcome.scene is None: response = _response(outcome.message or "I could not prepare that scene safely.", intent, current, AssistantResponseType.SAFE_ERROR, status="BLOCKED")
            else:
                current.pending_scene_proposal = outcome.scene; current.pending_schedule_proposal = None
                response = _response(_render(lang, "scene_confirm", name=outcome.scene.display_name, count=len(outcome.scene.actions)), intent, current, AssistantResponseType.CLARIFICATION, requires_clarification=True, scene_proposal=outcome.scene)
        current.last_response = response; current.append_assistant_message(response.response_text); return response, current
    # An action request is intentionally routed back to the R15.5 gateway by
    # graph.py; this fallback makes direct harness calls safe.
    response = _response("No schedule or scene was created.", intent, current, AssistantResponseType.ACTION_NOT_ENABLED, status="BLOCKED")
    current.last_response = response; current.append_assistant_message(response.response_text); return response, current


class DeterministicCreationGateway:
    """TEST_ONLY authoritative simulator with duplicate and race protection."""
    def __init__(self, *, devices: list[dict[str, Any]] | None = None, property_timezones: dict[str, str] | None = None) -> None:
        self.devices = devices or []
        self.property_timezones = property_timezones or {}
        self._lock = RLock(); self.schedule_proposals: dict[UUID, AssistantScheduleProposalV1] = {}; self.scene_proposals: dict[UUID, AssistantSceneProposalV1] = {}
        self.schedules: dict[str, AssistantScheduleCreationResultV1] = {}; self.scenes: dict[str, AssistantSceneCreationResultV1] = {}; self.cancelled: set[UUID] = set()

    def _property_devices(self, context: AssistantToolContextV1) -> list[dict[str, Any]]:
        key = context.property_id or str(context.context_id)
        return [d for d in self.devices if str(d.get("property_id", key)) == key]

    def _resolve(self, room: str, device: str, context: AssistantToolContextV1) -> list[dict[str, Any]]:
        values = self._property_devices(context); rn, dn = _norm(room), _norm(device)
        def match(item: dict[str, Any]) -> bool:
            actual_room = _norm(item.get("room") or item.get("room_name")); actual_name = _norm(item.get("display_name") or item.get("device")); dtype = _norm(item.get("device_type"))
            room_ok = not rn or rn in actual_room or actual_room in rn or (rn in {"salon", "الصالون"} and "living" in actual_room) or (rn in {"bedroom", "بيت النعاس", "chambre"} and "bedroom" in actual_room)
            device_ok = dn in actual_name or (dn in {"daw", "ضو", "light", "lumiere", "نور"} and "light" in dtype) or (dn in {"clim", "climatiseur", "ac"} and "air" in dtype) or (dn in {"rideau", "curtain", "ريدو"} and "curtain" in dtype)
            return room_ok and device_ok
        return [v for v in values if match(v)]

    def propose_schedule(self, proposal: AssistantScheduleProposalV1, context: AssistantToolContextV1) -> CreationProposalOutcome:
        if context.is_expired(): return CreationProposalOutcome("BLOCKED", message="ASSISTANT_CONTEXT_EXPIRED")
        matches = self._resolve(proposal.room_reference, proposal.device_reference, context)
        if not matches: return CreationProposalOutcome("NOT_FOUND", message="No authorized device matches this request")
        if len(matches) > 1: return CreationProposalOutcome("AMBIGUOUS", candidates=[str(m.get("display_name", "device")) for m in matches[:10]], message="More than one device matches")
        item = matches[0]; capabilities = {str(c).upper() for c in item.get("capabilities", [])}; cap = proposal.capability.upper()
        if cap not in capabilities and not (cap == "TURN_OFF" and "TURN_OFF" in capabilities) and not (cap == "TURN_ON" and "TURN_ON" in capabilities): return CreationProposalOutcome("BLOCKED", message="Capability is not supported")
        safe = proposal
        self.schedule_proposals[safe.proposal_id] = safe; ASSISTANT_SCHEDULE_PROPOSALS.labels("PROPOSED").inc(); return CreationProposalOutcome("PROPOSED", schedule=safe)

    def confirm_schedule(self, proposal_id: UUID, context: AssistantToolContextV1) -> AssistantScheduleCreationResultV1:
        with self._lock:
            if context.is_expired(): raise CreationGatewayError("ASSISTANT_CONTEXT_EXPIRED")
            proposal = self.schedule_proposals.get(proposal_id)
            if proposal is None or proposal_id in self.cancelled: return AssistantScheduleCreationResultV1(proposal_id=proposal_id, display_name="schedule", status=CreationResultStatus.CANCELLED)
            if proposal.expires_at <= datetime.now(timezone.utc): return AssistantScheduleCreationResultV1(proposal_id=proposal_id, display_name=proposal.display_name, status=CreationResultStatus.EXPIRED)
            key = f"{context.property_id or context.context_id}|{proposal.temporal.recurrence_type}|{proposal.temporal.local_time}|{proposal.room_reference}|{proposal.device_reference}|{proposal.normalized_action.value}"
            if key in self.schedules:
                ASSISTANT_CREATION_IDEMPOTENT_REPLAYS.labels("schedule").inc(); result = self.schedules[key].model_copy(update={"status": CreationResultStatus.ALREADY_CREATED}); ASSISTANT_SCHEDULE_CREATIONS.labels("ALREADY_CREATED").inc(); return result
            result = AssistantScheduleCreationResultV1(proposal_id=proposal_id, resource_reference=f"schedule:test-{proposal_id.hex[:12]}", display_name=proposal.display_name, status=CreationResultStatus.CREATED, summary=key, timezone=proposal.temporal.timezone, recurrence=proposal.temporal.recurrence_type.value, correlation_id=proposal.correlation_id)
            self.schedules[key] = result; ASSISTANT_SCHEDULE_CREATIONS.labels("CREATED").inc(); return result

    def cancel_schedule(self, proposal_id: UUID, context: AssistantToolContextV1) -> str:
        if context.is_expired(): raise CreationGatewayError("ASSISTANT_CONTEXT_EXPIRED")
        self.cancelled.add(proposal_id); return "CANCELLED"

    def propose_scene(self, proposal: AssistantSceneProposalV1, context: AssistantToolContextV1) -> CreationProposalOutcome:
        if context.is_expired(): return CreationProposalOutcome("BLOCKED", message="ASSISTANT_CONTEXT_EXPIRED")
        resolved: list[AssistantSceneActionProposalV1] = []
        for action in proposal.actions:
            matches = self._resolve(action.room_reference, action.device_reference, context)
            if not matches: return CreationProposalOutcome("NOT_FOUND", message="A scene device could not be found")
            if len(matches) > 1: return CreationProposalOutcome("AMBIGUOUS", candidates=[str(m.get("display_name", "device")) for m in matches[:10]], message="A scene device is ambiguous")
            caps = {str(c).upper() for c in matches[0].get("capabilities", [])}
            if action.capability.upper() not in caps: return CreationProposalOutcome("BLOCKED", message="A scene capability is not supported")
            resolved.append(action.model_copy(update={"room_reference": str(matches[0].get("room", action.room_reference)), "device_reference": str(matches[0].get("display_name", action.device_reference))}))
        safe = proposal.model_copy(update={"actions": resolved}); self.scene_proposals[safe.proposal_id] = safe; ASSISTANT_SCENE_PROPOSALS.labels("PROPOSED").inc(); return CreationProposalOutcome("PROPOSED", scene=safe)

    def confirm_scene(self, proposal_id: UUID, context: AssistantToolContextV1) -> AssistantSceneCreationResultV1:
        with self._lock:
            if context.is_expired(): raise CreationGatewayError("ASSISTANT_CONTEXT_EXPIRED")
            proposal = self.scene_proposals.get(proposal_id)
            if proposal is None or proposal_id in self.cancelled: return AssistantSceneCreationResultV1(proposal_id=proposal_id, display_name="scene", status=CreationResultStatus.CANCELLED)
            if proposal.expires_at <= datetime.now(timezone.utc): return AssistantSceneCreationResultV1(proposal_id=proposal_id, display_name=proposal.display_name, status=CreationResultStatus.EXPIRED)
            key = f"{context.property_id or context.context_id}|{proposal.display_name.casefold()}|" + "|".join(f"{a.device_reference}:{a.capability}:{a.normalized_value}" for a in proposal.actions)
            if key in self.scenes:
                ASSISTANT_CREATION_IDEMPOTENT_REPLAYS.labels("scene").inc(); return self.scenes[key].model_copy(update={"status": CreationResultStatus.ALREADY_CREATED})
            result = AssistantSceneCreationResultV1(proposal_id=proposal_id, resource_reference=f"scene:test-{proposal_id.hex[:12]}", display_name=proposal.display_name, status=CreationResultStatus.CREATED, action_count=len(proposal.actions), summary=key, correlation_id=proposal.correlation_id)
            self.scenes[key] = result; ASSISTANT_SCENE_CREATIONS.labels("CREATED").inc(); return result

    def cancel_scene(self, proposal_id: UUID, context: AssistantToolContextV1) -> str:
        if context.is_expired(): raise CreationGatewayError("ASSISTANT_CONTEXT_EXPIRED")
        self.cancelled.add(proposal_id); return "CANCELLED"


class SpringCreationGateway:
    """HTTP adapter; Spring owns authorization and canonical persistence."""
    def __init__(self, base_url: str, service_token: SecretStr, timeout_seconds: float = 5.0, http_client: Any | None = None) -> None:
        if not base_url.startswith(("http://", "https://")): raise ValueError("AI_GATEWAY_BASE_URL_INVALID")
        if not service_token.get_secret_value(): raise ValueError("AI_SERVICE_TOKEN_MISSING")
        self.base_url = base_url.rstrip("/"); self._token = service_token; self.timeout_seconds = max(.1, min(float(timeout_seconds), 30)); self._http_client = http_client

    def _post(self, route: str, payload: dict[str, Any]) -> dict[str, Any]:
        import httpx
        client = self._http_client or httpx; headers = {"Authorization": f"Bearer {self._token.get_secret_value()}", "Accept": "application/json"}; inject_trace_context(headers)
        try:
            response = client.post(f"{self.base_url}/internal/ai/v1/creations/{route}", json=payload, headers=headers, timeout=self.timeout_seconds)
            if response.status_code in (401, 403): raise CreationGatewayError("ASSISTANT_CONTEXT_FORBIDDEN")
            if response.status_code >= 500: raise CreationGatewayError("CREATION_GATEWAY_UNAVAILABLE")
            response.raise_for_status(); body = response.json()
            if not isinstance(body, dict): raise CreationGatewayError("CREATION_GATEWAY_INVALID_RESPONSE")
            return body
        except CreationGatewayError: raise
        except (httpx.TimeoutException, TimeoutError) as error: raise CreationGatewayError("CREATION_GATEWAY_TIMEOUT") from error
        except Exception as error: raise CreationGatewayError("CREATION_GATEWAY_PROVIDER_ERROR") from error

    def propose_schedule(self, proposal: AssistantScheduleProposalV1, context: AssistantToolContextV1) -> CreationProposalOutcome:
        body = self._post("schedules/proposals", {"contextId": str(context.context_id), "input": _camelize(proposal.model_dump(mode="json"))}); return CreationProposalOutcome(outcome=body.get("outcome", "ERROR"), schedule=AssistantScheduleProposalV1.model_validate(body["proposal"]) if body.get("proposal") else None, candidates=body.get("candidates"), message=body.get("message"))
    def confirm_schedule(self, proposal_id: UUID, context: AssistantToolContextV1) -> AssistantScheduleCreationResultV1:
        return AssistantScheduleCreationResultV1.model_validate(self._post("schedules/confirm", {"contextId": str(context.context_id), "proposalId": str(proposal_id), "confirmed": True}))
    def cancel_schedule(self, proposal_id: UUID, context: AssistantToolContextV1) -> str:
        return str(self._post("schedules/cancel", {"contextId": str(context.context_id), "proposalId": str(proposal_id)}).get("status", "CANCELLED"))
    def propose_scene(self, proposal: AssistantSceneProposalV1, context: AssistantToolContextV1) -> CreationProposalOutcome:
        body = self._post("scenes/proposals", {"contextId": str(context.context_id), "input": _camelize(proposal.model_dump(mode="json"))}); return CreationProposalOutcome(outcome=body.get("outcome", "ERROR"), scene=AssistantSceneProposalV1.model_validate(body["proposal"]) if body.get("proposal") else None, candidates=body.get("candidates"), message=body.get("message"))
    def confirm_scene(self, proposal_id: UUID, context: AssistantToolContextV1) -> AssistantSceneCreationResultV1:
        return AssistantSceneCreationResultV1.model_validate(self._post("scenes/confirm", {"contextId": str(context.context_id), "proposalId": str(proposal_id), "confirmed": True}))
    def cancel_scene(self, proposal_id: UUID, context: AssistantToolContextV1) -> str:
        return str(self._post("scenes/cancel", {"contextId": str(context.context_id), "proposalId": str(proposal_id)}).get("status", "CANCELLED"))


__all__ = ["CREATION_API_VERSION", "CREATION_POLICY_VERSION", "CreationGatewayError", "CreationProposalOutcome", "DeterministicCreationGateway", "SpringCreationGateway", "AssistantMutationToolName", "MUTATION_TOOLS", "require_mutation_tool", "parse_schedule_proposal", "parse_scene_proposal", "run_creation_turn"]
