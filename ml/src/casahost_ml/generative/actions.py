"""Safe natural-language device actions for M10-R15.5.

The generative package never speaks MQTT and never receives a device command
credential. It creates a short-lived typed proposal and delegates both
resolution and execution to a Spring gateway. DeterministicActionGateway is
TEST_ONLY and makes the lifecycle testable without hardware.
"""

from __future__ import annotations

import re
from threading import RLock
from datetime import datetime, timedelta, timezone
from typing import Any, Protocol
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, SecretStr

from ..api.metrics import (
    ASSISTANT_ACTION_BLOCKED,
    ASSISTANT_ACTION_CANCELLATIONS,
    ASSISTANT_ACTION_CONFIRMATIONS,
    ASSISTANT_ACTION_EXECUTIONS,
    ASSISTANT_ACTION_FAILURES,
    ASSISTANT_ACTION_IDEMPOTENT_REPLAYS,
    ASSISTANT_ACTION_PROPOSALS,
)
from ..api.tracing import inject_trace_context, span
from .intent import classify_intent
from .schemas import (
    AssistantDeviceActionProposalV1,
    AssistantDeviceActionResultV1,
    AssistantIntentCategory,
    AssistantIntentV1,
    AssistantResponseType,
    AssistantResponseV1,
    ConversationStateV1,
    ConfirmationState,
    DeviceActionPolicyDecision,
    DeviceActionResultStatus,
    GenerativeRuntimeStatus,
    LanguageProfileV1,
    PendingAssistantActionV1,
    RequestedAction,
)
from .tools import AssistantToolContextV1


POLICY_VERSION = "assistant_confirmation_policy_v3"
ACTION_API_VERSION = "r15.5"
_VALUE_ACTIONS = {
    RequestedAction.SET_POSITION, RequestedAction.SET_BRIGHTNESS,
    RequestedAction.SET_TEMPERATURE, RequestedAction.SET_MODE,
    RequestedAction.SET_FAN_SPEED,
}
_BLOCKED_ACTIONS = {RequestedAction.UNLOCK}
_CAPABILITY_ALIASES = {action: action.value for action in RequestedAction}


class ActionProposalOutcome(BaseModel):
    model_config = ConfigDict(extra="forbid")
    outcome: str = Field(pattern=r"^[A-Z_]{3,40}$")
    proposal: AssistantDeviceActionProposalV1 | None = None
    candidates: list[str] = Field(default_factory=list, max_length=10)
    message: str | None = Field(default=None, max_length=500)


class ActionGatewayError(RuntimeError):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class DeviceActionGateway(Protocol):
    def propose(self, proposal: AssistantDeviceActionProposalV1, context: AssistantToolContextV1) -> ActionProposalOutcome: ...
    def confirm(self, proposal_id: UUID, context: AssistantToolContextV1) -> AssistantDeviceActionResultV1: ...
    def cancel(self, proposal_id: UUID, context: AssistantToolContextV1) -> str: ...


class DeviceActionPolicy:
    """Versioned risk policy for a single, unambiguous device action.

    Spring remains the final authorization/execution authority.  This policy
    only decides whether a validated low-risk proposal may be handed to the
    canonical gateway immediately; it never grants access or creates a
    DeviceCommand itself.
    """

    version = POLICY_VERSION

    @classmethod
    def decision(cls, action: RequestedAction, *, bulk: bool = False, delayed: bool = False) -> DeviceActionPolicyDecision:
        if action in _BLOCKED_ACTIONS:
            return DeviceActionPolicyDecision.BLOCKED
        if action == RequestedAction.LOCK or bulk or delayed:
            return DeviceActionPolicyDecision.CONFIRMATION_REQUIRED
        return DeviceActionPolicyDecision.NO_CONFIRMATION_REQUIRED

    @classmethod
    def requires_confirmation(cls, action: RequestedAction) -> bool:
        return cls.decision(action) == DeviceActionPolicyDecision.CONFIRMATION_REQUIRED


def _number(text: str) -> float | None:
    match = re.search(r"(?<![a-z])(-?\d+(?:[\.,]\d+)?)", text.casefold())
    if not match:
        return None
    try:
        return float(match.group(1).replace(",", "."))
    except ValueError:
        return None


def normalize_action_request(intent: AssistantIntentV1, text: str) -> tuple[RequestedAction | None, float | str | None, str | None]:
    """Normalize an intent to a capability/value pair without guessing IDs."""
    action = intent.requested_action
    lowered = text.casefold()
    if action is None:
        return None, None, "ACTION_NOT_RECOGNIZED"
    if action in {RequestedAction.SET_POSITION, RequestedAction.SET_BRIGHTNESS}:
        value = intent.parameter_value
        if value is None and any(marker in lowered for marker in ("l nos", "lnos", "للنص", "النص")):
            value = 50
        if value is None:
            return action, None, "ACTION_PARAMETER_REQUIRED"
        try:
            numeric = float(value)
        except (ValueError, TypeError):
            return action, None, "ACTION_PARAMETER_INVALID"
        if not 0 <= numeric <= 100:
            return action, numeric, "ACTION_PARAMETER_OUT_OF_RANGE"
        return action, int(numeric) if numeric.is_integer() else numeric, None
    if action == RequestedAction.SET_TEMPERATURE:
        value = intent.parameter_value if intent.parameter_value is not None else _number(text)
        if value is None:
            return action, None, "ACTION_PARAMETER_REQUIRED"
        try:
            numeric = float(value)
        except (ValueError, TypeError):
            return action, None, "ACTION_PARAMETER_INVALID"
        if numeric < -30 or numeric > 50:
            return action, numeric, "ACTION_PARAMETER_OUT_OF_RANGE"
        return action, int(numeric) if numeric.is_integer() else numeric, None
    if action in {RequestedAction.SET_MODE, RequestedAction.SET_FAN_SPEED}:
        value = intent.parameter_value
        return (action, value, None) if value is not None else (action, None, "ACTION_PARAMETER_REQUIRED")
    return action, None, None


def _is_confirmation(text: str) -> bool:
    return bool(re.search(r"^(?:yes|y|ok|okay|confirm|oui|d'accord|اه|آه|ايه|نعم|واخا|wa5a|wakha|ah|aah|na3am)\b", text.strip().casefold()))


def _is_cancel(text: str) -> bool:
    return bool(re.search(r"^(?:no|non|cancel|annule|لا|مابغيتش|mabghitch|la)\b", text.strip().casefold()))


def _is_modification(text: str) -> bool:
    lowered = text.casefold()
    return any(marker in lowered for marker in ("change", "modify", "modifier", "بدل", "dirha", "ديرها")) or _number(text) is not None


def _copy(language: LanguageProfileV1, key: str, **kwargs: Any) -> str:
    if language == LanguageProfileV1.DARIJA_ARABIC:
        values = {"blocked": "ما نقدرش ننفذ هاد الطلب بهاد المرحلة.", "clarify": "خصني نعرف بالضبط شنو هو الجهاز اللي بغيتي.", "not_found": "ما لقيتش هاد الجهاز فهاد الدار.", "confirm": "نبغي {action} {device}. نأكد؟", "cancelled": "تلغات العملية وما تبدل والو.", "expired": "سال وقت هاد الطلب. عاود طلبو من جديد.", "accepted": "صيفطت أمر {action} لـ{device}.", "confirmed": "تأكد أن {action} تطبق على {device}.", "failed": "ما قدرتش نطبق هاد العملية دابا.", "parameter": "عطيني القيمة اللي بغيتي لهاد العملية."}
    elif language in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH}:
        values = {"blocked": "Ma n9drch نفذ had talab f had lmar7ala.", "clarify": "Khasni n3ref bddabt achmen device kat9sed.", "not_found": "Ma l9itch had device f had ddar.", "confirm": "Bghit {action} {device}. N2kdo?", "cancelled": "Tlgat l3amaliya, ma تبدل walo.", "expired": "Sal lwa9t dyal had talab. 3awd talabha.", "accepted": "Sift أمر {action} l {device}.", "confirmed": "T2ked belli {action} ttb9 3la {device}.", "failed": "Ma قدرتش nطبق had l3amaliya daba.", "parameter": "3tini l9ima li bghiti l had l3amaliya."}
    elif language == LanguageProfileV1.FRENCH:
        values = {"blocked": "Je ne peux pas exécuter cette demande à ce stade.", "clarify": "Quel appareil voulez-vous utiliser ?", "not_found": "Je n’ai pas trouvé cet appareil dans cette propriété.", "confirm": "Je vais {action} {device}. Confirmez-vous ?", "cancelled": "Action annulée, rien n’a été modifié.", "expired": "Cette demande a expiré. Veuillez réessayer.", "accepted": "La commande {action} a été envoyée à {device}.", "confirmed": "La commande {action} a été confirmée pour {device}.", "failed": "Je n’ai pas pu appliquer cette action maintenant.", "parameter": "Quelle valeur souhaitez-vous utiliser ?"}
    elif language == LanguageProfileV1.ARABIC:
        values = {"blocked": "لا يمكنني تنفيذ هذا الطلب في هذه المرحلة.", "clarify": "أي جهاز تقصد؟", "not_found": "لم أجد هذا الجهاز في هذا العقار.", "confirm": "سأقوم بـ{action} {device}. هل تؤكد؟", "cancelled": "تم إلغاء العملية ولم يتغير شيء.", "expired": "انتهت صلاحية هذا الطلب. حاول مرة أخرى.", "accepted": "تم إرسال أمر {action} إلى {device}.", "confirmed": "تم تأكيد أمر {action} للجهاز {device}.", "failed": "تعذر تنفيذ العملية الآن.", "parameter": "ما القيمة التي تريدها؟"}
    else:
        values = {"blocked": "I can’t execute that request in this phase.", "clarify": "Which device do you mean?", "not_found": "I couldn’t find that device in this property.", "confirm": "I’m going to {action} {device}. Please confirm.", "cancelled": "Action cancelled; nothing was changed.", "expired": "That request expired. Please try again.", "accepted": "The {action} command was sent to {device}.", "confirmed": "The {action} command was confirmed for {device}.", "failed": "I couldn’t apply that action right now.", "parameter": "What value should I use?"}
    return values[key].format(**kwargs)


def _action_label(action: RequestedAction, value: float | str | None = None, language: LanguageProfileV1 | None = None) -> str:
    labels = {RequestedAction.TURN_ON: "turn on", RequestedAction.TURN_OFF: "turn off", RequestedAction.OPEN: "open", RequestedAction.CLOSE: "close", RequestedAction.LOCK: "lock", RequestedAction.UNLOCK: "unlock", RequestedAction.SET_POSITION: "set position", RequestedAction.SET_BRIGHTNESS: "set brightness", RequestedAction.SET_TEMPERATURE: "set temperature", RequestedAction.SET_MODE: "set mode", RequestedAction.SET_FAN_SPEED: "set fan speed"}
    if language == LanguageProfileV1.DARIJA_ARABIC:
        labels.update({RequestedAction.TURN_ON: "نشعل", RequestedAction.TURN_OFF: "نطفي", RequestedAction.OPEN: "نحل", RequestedAction.CLOSE: "نسد", RequestedAction.SET_POSITION: "نضبط الموضع", RequestedAction.SET_BRIGHTNESS: "نضبط الضو", RequestedAction.SET_TEMPERATURE: "نضبط الحرارة"})
    elif language in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH}:
        labels.update({RequestedAction.TURN_ON: "nch3el", RequestedAction.TURN_OFF: "ntfi", RequestedAction.OPEN: "n7ell", RequestedAction.CLOSE: "nsed", RequestedAction.SET_POSITION: "n9ad l-position", RequestedAction.SET_BRIGHTNESS: "n9ad daw", RequestedAction.SET_TEMPERATURE: "n9ad température"})
    elif language == LanguageProfileV1.FRENCH:
        labels.update({RequestedAction.TURN_ON: "allumer", RequestedAction.TURN_OFF: "éteindre", RequestedAction.OPEN: "ouvrir", RequestedAction.CLOSE: "fermer", RequestedAction.SET_POSITION: "régler la position", RequestedAction.SET_BRIGHTNESS: "régler la luminosité", RequestedAction.SET_TEMPERATURE: "régler la température"})
    elif language == LanguageProfileV1.ARABIC:
        labels.update({RequestedAction.TURN_ON: "تشغيل", RequestedAction.TURN_OFF: "إطفاء", RequestedAction.OPEN: "فتح", RequestedAction.CLOSE: "إغلاق", RequestedAction.SET_POSITION: "ضبط الموضع", RequestedAction.SET_BRIGHTNESS: "ضبط السطوع", RequestedAction.SET_TEMPERATURE: "ضبط الحرارة"})
    if value is None:
        return labels.get(action, action.value)
    suffix = " to "
    if language == LanguageProfileV1.DARIJA_ARABIC:
        suffix = " لـ"
    elif language in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH}:
        suffix = " l "
    elif language == LanguageProfileV1.FRENCH:
        suffix = " à "
    elif language == LanguageProfileV1.ARABIC:
        suffix = " إلى "
    return f"{labels.get(action, action.value)}{suffix}{value}"


def _proposal_pending(proposal: AssistantDeviceActionProposalV1) -> PendingAssistantActionV1:
    confirmation = ConfirmationState.CONFIRMATION_REQUIRED if proposal.confirmation_required == DeviceActionPolicyDecision.CONFIRMATION_REQUIRED else ConfirmationState.NO_CONFIRMATION_REQUIRED
    return PendingAssistantActionV1(intent=AssistantIntentCategory.DEVICE_ACTION_REQUEST, requested_action=proposal.normalized_action, room_reference=proposal.resolved_room, device_reference=proposal.resolved_device, parameter_value=proposal.normalized_value, confirmation_state=confirmation, expires_at=proposal.expires_at)


def _intent_for(text: str, state: ConversationStateV1) -> AssistantIntentV1:
    parsed = classify_intent(text, state)
    if state.language_profile == LanguageProfileV1.UNKNOWN and parsed.language != LanguageProfileV1.UNKNOWN:
        state.language_profile = parsed.language
    if state.language_profile != LanguageProfileV1.UNKNOWN:
        return parsed.model_copy(update={"language": state.language_profile, "response_language": state.language_profile})
    return parsed


def _response(intent: AssistantIntentV1, *, text: str, response_type: AssistantResponseType, conversation_id: UUID, proposal: AssistantDeviceActionProposalV1 | None = None, result: AssistantDeviceActionResultV1 | None = None, clarification_options: list[str] | None = None, status: GenerativeRuntimeStatus = GenerativeRuntimeStatus.OK) -> AssistantResponseV1:
    return AssistantResponseV1(conversation_id=conversation_id, response_text=text, language=intent.response_language, intent=intent.intent, status=status, intent_contract=intent, pending_action=_proposal_pending(proposal) if proposal else None, device_action_proposal=proposal, device_action_result=result, response_type=response_type, requires_clarification=response_type == AssistantResponseType.CLARIFICATION, clarification_options=clarification_options or [], action_request_detected=True, action_execution_status=result.result_status.value if result else "PROPOSAL_ONLY")


def _gateway_propose(gateway: DeviceActionGateway, proposal: AssistantDeviceActionProposalV1, context: AssistantToolContextV1) -> ActionProposalOutcome:
    with span("casahost.generative.device_action", {"operation": "proposal", "tool_name": "execute_device_action", "outcome_category": "propose"}):
        return gateway.propose(proposal, context)


def _gateway_confirm(gateway: DeviceActionGateway, proposal_id: UUID, context: AssistantToolContextV1) -> AssistantDeviceActionResultV1:
    with span("casahost.generative.device_action", {"operation": "confirmation", "tool_name": "execute_device_action", "outcome_category": "confirm"}):
        return gateway.confirm(proposal_id, context)


def _gateway_cancel(gateway: DeviceActionGateway, proposal_id: UUID, context: AssistantToolContextV1) -> str:
    with span("casahost.generative.device_action", {"operation": "cancellation", "tool_name": "execute_device_action", "outcome_category": "cancel"}):
        return gateway.cancel(proposal_id, context)


def _direct_result_response(
    *, intent: AssistantIntentV1, proposal: AssistantDeviceActionProposalV1,
    gateway: DeviceActionGateway, context: AssistantToolContextV1,
    conversation_id: UUID,
) -> AssistantResponseV1:
    """Execute an already validated low-risk proposal exactly once.

    The proposal is still created and confirmed through the gateway so Spring
    can reauthorize the target and enforce durable idempotency.  This helper
    deliberately has no direct device/infrastructure access.
    """
    try:
        result = _gateway_confirm(gateway, proposal.proposal_id, context)
    except ActionGatewayError as error:
        result = AssistantDeviceActionResultV1(
            proposal_id=proposal.proposal_id,
            result_status=DeviceActionResultStatus.FAILED,
            device_reference=proposal.resolved_device,
            action=proposal.normalized_action,
            value=proposal.normalized_value,
            physical_outcome=error.code,
            correlation_id=proposal.correlation_id,
        )
    if result.result_status in {
        DeviceActionResultStatus.COMMAND_ACCEPTED,
        DeviceActionResultStatus.DEVICE_CONFIRMED,
        DeviceActionResultStatus.ALREADY_SATISFIED,
        DeviceActionResultStatus.ALREADY_EXECUTED,
    }:
        message_key = "confirmed" if result.result_status == DeviceActionResultStatus.DEVICE_CONFIRMED else "accepted"
        response_type = AssistantResponseType.ANSWER
        status = GenerativeRuntimeStatus.OK
    else:
        message_key = "failed" if result.result_status != DeviceActionResultStatus.EXPIRED else "expired"
        response_type = AssistantResponseType.CONTEXT_EXPIRED if result.result_status == DeviceActionResultStatus.EXPIRED else AssistantResponseType.UNAVAILABLE
        status = GenerativeRuntimeStatus.BLOCKED
    return _response(
        intent.model_copy(update={"confirmation_state": ConfirmationState.NO_CONFIRMATION_REQUIRED, "execution_allowed": False}),
        text=_copy(intent.response_language, message_key, action=_action_label(proposal.normalized_action, proposal.normalized_value, intent.response_language), device=proposal.resolved_device),
        response_type=response_type,
        conversation_id=conversation_id,
        result=result,
        status=status,
    )


def run_device_action_turn(user_text: str, *, context: AssistantToolContextV1, gateway: DeviceActionGateway, state: ConversationStateV1 | None = None, proposal_ttl_seconds: int = 60) -> tuple[AssistantResponseV1, ConversationStateV1]:
    """Run one action turn through proposal -> confirmation -> execution."""
    current = state or ConversationStateV1(property_context_id=context.property_id or str(context.context_id))
    if context.is_expired():
        intent = _intent_for(user_text, current)
        response = _response(intent, text=_copy(intent.response_language, "expired"), response_type=AssistantResponseType.CONTEXT_EXPIRED, conversation_id=current.conversation_id, status=GenerativeRuntimeStatus.BLOCKED)
        current.pending_device_action = None
        current.pending_confirmation = None
        current.append_user_message(user_text); current.append_assistant_message(response.response_text)
        current.last_response = response
        return response, current
    if current.property_context_id not in {None, context.property_id, str(context.context_id)}:
        raise ValueError("PROPERTY_CONTEXT_MISMATCH")
    current.property_context_id = str(context.context_id)
    current.context_expires_at = context.expires_at
    current.append_user_message(user_text)
    pending = current.pending_device_action
    if pending is not None:
        if pending.property_context_id not in {str(context.context_id), context.property_id or ""}:
            raise ValueError("PROPERTY_CONTEXT_MISMATCH")
        if pending.expires_at <= datetime.now(timezone.utc):
            current.pending_device_action = None; current.pending_confirmation = None
            intent = _intent_for(user_text, current)
            response = _response(intent, text=_copy(intent.response_language, "expired"), response_type=AssistantResponseType.CONTEXT_EXPIRED, conversation_id=current.conversation_id, status=GenerativeRuntimeStatus.BLOCKED)
        elif _is_cancel(user_text):
            try:
                _gateway_cancel(gateway, pending.proposal_id, context)
            except ActionGatewayError:
                intent = _intent_for(user_text, current)
                response = _response(intent, text=_copy(intent.response_language, "failed"), response_type=AssistantResponseType.UNAVAILABLE, conversation_id=current.conversation_id, proposal=pending, status=GenerativeRuntimeStatus.BLOCKED)
                current.last_response = response; current.append_assistant_message(response.response_text)
                return response, current
            current.pending_device_action = None; current.pending_confirmation = None
            ASSISTANT_ACTION_CANCELLATIONS.inc()
            intent = _intent_for(user_text, current)
            response = _response(intent, text=_copy(intent.response_language, "cancelled"), response_type=AssistantResponseType.ANSWER, conversation_id=current.conversation_id)
        elif _is_modification(user_text) and not _is_confirmation(user_text):
            try:
                _gateway_cancel(gateway, pending.proposal_id, context)
            except ActionGatewayError:
                intent = _intent_for(user_text, current)
                response = _response(intent, text=_copy(intent.response_language, "failed"), response_type=AssistantResponseType.UNAVAILABLE, conversation_id=current.conversation_id, proposal=pending, status=GenerativeRuntimeStatus.BLOCKED)
                current.last_response = response; current.append_assistant_message(response.response_text)
                return response, current
            intent = _intent_for(f"{pending.normalized_action.value} {user_text}", current).model_copy(update={"intent": AssistantIntentCategory.DEVICE_ACTION_REQUEST, "requested_action": pending.normalized_action, "room_reference": pending.resolved_room, "device_reference": pending.resolved_device})
            action, value, error = normalize_action_request(intent, user_text)
            if error:
                response = _response(intent, text=_copy(intent.response_language, "parameter"), response_type=AssistantResponseType.CLARIFICATION, conversation_id=current.conversation_id)
            else:
                replacement = AssistantDeviceActionProposalV1(conversation_id=current.conversation_id, property_context_id=str(context.context_id), resolved_room=pending.resolved_room, resolved_device=pending.resolved_device, capability=_CAPABILITY_ALIASES[action], normalized_action=action, normalized_value=value, confirmation_required=DeviceActionPolicy.decision(action, delayed=any(marker in user_text.casefold() for marker in ("in 20 minutes", "dans 20", "من بعد", "mn ba3d"))), expires_at=datetime.now(timezone.utc) + timedelta(seconds=max(10, min(proposal_ttl_seconds, 600))), correlation_id=context.context_id.hex)
                try:
                    outcome = _gateway_propose(gateway, replacement, context)
                except ActionGatewayError:
                    outcome = ActionProposalOutcome(outcome="ERROR", message=_copy(intent.response_language, "failed"))
                current.pending_device_action = outcome.proposal if outcome.outcome == "PROPOSED" and outcome.proposal else None
                current.pending_confirmation = _proposal_pending(current.pending_device_action) if current.pending_device_action else None
                if outcome.outcome != "PROPOSED" or current.pending_device_action is None:
                    response = _response(intent, text=outcome.message or _copy(intent.response_language, "failed"), response_type=AssistantResponseType.SAFE_ERROR, conversation_id=current.conversation_id, status=GenerativeRuntimeStatus.BLOCKED)
                else:
                    if replacement.confirmation_required == DeviceActionPolicyDecision.NO_CONFIRMATION_REQUIRED:
                        current.pending_device_action = None
                        current.pending_confirmation = None
                        response = _direct_result_response(intent=intent, proposal=replacement, gateway=gateway, context=context, conversation_id=current.conversation_id)
                    else:
                        response = _response(intent, text=_copy(intent.response_language, "confirm", action=_action_label(action, value, intent.response_language), device=replacement.resolved_device), response_type=AssistantResponseType.CLARIFICATION, conversation_id=current.conversation_id, proposal=current.pending_device_action)
        elif _is_confirmation(user_text):
            try:
                result = _gateway_confirm(gateway, pending.proposal_id, context)
            except ActionGatewayError as error:
                result = AssistantDeviceActionResultV1(proposal_id=pending.proposal_id, result_status=DeviceActionResultStatus.FAILED, device_reference=pending.resolved_device, action=pending.normalized_action, value=pending.normalized_value, physical_outcome=error.code, correlation_id=pending.correlation_id)
            current.pending_device_action = None if result.result_status not in {DeviceActionResultStatus.FAILED, DeviceActionResultStatus.CONTROLLER_OFFLINE, DeviceActionResultStatus.UNKNOWN_STATE} else pending
            current.pending_confirmation = _proposal_pending(current.pending_device_action) if current.pending_device_action else None
            ASSISTANT_ACTION_CONFIRMATIONS.inc()
            intent = _intent_for(user_text, current)
            if result.result_status in {DeviceActionResultStatus.COMMAND_ACCEPTED, DeviceActionResultStatus.ALREADY_SATISFIED, DeviceActionResultStatus.ALREADY_EXECUTED}:
                response = _response(intent, text=_copy(intent.response_language, "accepted", action=_action_label(pending.normalized_action, pending.normalized_value, intent.response_language), device=pending.resolved_device), response_type=AssistantResponseType.ANSWER, conversation_id=current.conversation_id, proposal=pending, result=result)
            elif result.result_status == DeviceActionResultStatus.DEVICE_CONFIRMED:
                response = _response(intent, text=_copy(intent.response_language, "confirmed", action=_action_label(pending.normalized_action, pending.normalized_value, intent.response_language), device=pending.resolved_device), response_type=AssistantResponseType.ANSWER, conversation_id=current.conversation_id, proposal=pending, result=result)
            elif result.result_status == DeviceActionResultStatus.EXPIRED:
                response = _response(intent, text=_copy(intent.response_language, "expired"), response_type=AssistantResponseType.CONTEXT_EXPIRED, conversation_id=current.conversation_id, proposal=pending, result=result, status=GenerativeRuntimeStatus.BLOCKED)
            else:
                response = _response(intent, text=_copy(intent.response_language, "failed"), response_type=AssistantResponseType.UNAVAILABLE, conversation_id=current.conversation_id, proposal=pending, result=result, status=GenerativeRuntimeStatus.BLOCKED)
        else:
            intent = _intent_for(user_text, current)
            response = _response(intent, text=_copy(intent.response_language, "confirm", action=_action_label(pending.normalized_action, pending.normalized_value, intent.response_language), device=pending.resolved_device), response_type=AssistantResponseType.CLARIFICATION, conversation_id=current.conversation_id, proposal=pending)
        current.last_response = response; current.append_assistant_message(response.response_text)
        return response, current
    # A repeated confirmation after the terminal response is a safe replay,
    # not a new natural-language command.  Ask the gateway for its idempotent
    # result while retaining the original proposal binding.
    if _is_confirmation(user_text) and current.last_response is not None and current.last_response.device_action_proposal is not None:
        prior = current.last_response.device_action_proposal
        result = _gateway_confirm(gateway, prior.proposal_id, context)
        intent = _intent_for(user_text, current)
        response = _response(intent, text=_copy(intent.response_language, "accepted", action=_action_label(prior.normalized_action, prior.normalized_value, intent.response_language), device=prior.resolved_device), response_type=AssistantResponseType.ANSWER, conversation_id=current.conversation_id, result=result)
        current.last_response = response; current.append_assistant_message(response.response_text)
        return response, current
    intent = _intent_for(user_text, current)
    if intent.intent != AssistantIntentCategory.DEVICE_ACTION_REQUEST:
        response = _response(intent, text=_copy(intent.response_language, "blocked"), response_type=AssistantResponseType.ACTION_NOT_ENABLED, conversation_id=current.conversation_id, status=GenerativeRuntimeStatus.BLOCKED)
        current.last_response = response; current.append_assistant_message(response.response_text)
        return response, current
    if intent.needs_clarification or not intent.room_reference or not intent.device_reference:
        response = _response(intent, text=intent.clarification_question or _copy(intent.response_language, "clarify"), response_type=AssistantResponseType.CLARIFICATION, conversation_id=current.conversation_id)
        current.last_response = response; current.append_assistant_message(response.response_text)
        return response, current
    action, value, error = normalize_action_request(intent, user_text)
    if action is None or error == "ACTION_NOT_RECOGNIZED":
        response = _response(intent, text=_copy(intent.response_language, "blocked"), response_type=AssistantResponseType.ACTION_NOT_ENABLED, conversation_id=current.conversation_id, status=GenerativeRuntimeStatus.BLOCKED)
        current.last_response = response; current.append_assistant_message(response.response_text)
        ASSISTANT_ACTION_BLOCKED.labels(error or "UNKNOWN_ACTION").inc()
        return response, current
    if error:
        response = _response(intent, text=_copy(intent.response_language, "parameter"), response_type=AssistantResponseType.CLARIFICATION, conversation_id=current.conversation_id)
        current.last_response = response; current.append_assistant_message(response.response_text)
        ASSISTANT_ACTION_BLOCKED.labels(error).inc()
        return response, current
    lowered = user_text.casefold()
    decision = DeviceActionPolicy.decision(action, bulk=any(marker in lowered for marker in ("all lights", "tous les", "كل الضو", "ga3 ldwaw", "kolchi")), delayed=any(marker in lowered for marker in ("in 20 minutes", "dans 20", "من بعد", "mn ba3d")))
    if decision == DeviceActionPolicyDecision.BLOCKED:
        response = _response(intent, text=_copy(intent.response_language, "blocked"), response_type=AssistantResponseType.ACTION_NOT_ENABLED, conversation_id=current.conversation_id, status=GenerativeRuntimeStatus.BLOCKED)
        current.last_response = response; current.append_assistant_message(response.response_text)
        ASSISTANT_ACTION_BLOCKED.labels(action.value).inc()
        return response, current
    proposal = AssistantDeviceActionProposalV1(conversation_id=current.conversation_id, property_context_id=str(context.context_id), resolved_room=intent.room_reference, resolved_device=intent.device_reference, capability=_CAPABILITY_ALIASES[action], normalized_action=action, normalized_value=value, confirmation_required=decision, expires_at=datetime.now(timezone.utc) + timedelta(seconds=max(10, min(proposal_ttl_seconds, 600))), correlation_id=context.context_id.hex)
    try:
        outcome = _gateway_propose(gateway, proposal, context)
    except ActionGatewayError:
        outcome = ActionProposalOutcome(outcome="ERROR", message=_copy(intent.response_language, "failed"))
    if outcome.outcome == "AMBIGUOUS":
        response = _response(intent, text=outcome.message or _copy(intent.response_language, "clarify"), response_type=AssistantResponseType.CLARIFICATION, conversation_id=current.conversation_id, clarification_options=outcome.candidates)
    elif outcome.outcome == "NOT_FOUND":
        response = _response(intent, text=outcome.message or _copy(intent.response_language, "not_found"), response_type=AssistantResponseType.NOT_FOUND, conversation_id=current.conversation_id)
    elif outcome.outcome == "BLOCKED":
        response = _response(intent, text=outcome.message or _copy(intent.response_language, "blocked"), response_type=AssistantResponseType.ACTION_NOT_ENABLED, conversation_id=current.conversation_id, status=GenerativeRuntimeStatus.BLOCKED)
    elif outcome.outcome != "PROPOSED" or outcome.proposal is None:
        response = _response(intent, text=_copy(intent.response_language, "failed"), response_type=AssistantResponseType.SAFE_ERROR, conversation_id=current.conversation_id, status=GenerativeRuntimeStatus.BLOCKED)
    else:
        if outcome.proposal.confirmation_required == DeviceActionPolicyDecision.NO_CONFIRMATION_REQUIRED:
            current.pending_device_action = None
            current.pending_confirmation = None
            response = _direct_result_response(intent=intent, proposal=outcome.proposal, gateway=gateway, context=context, conversation_id=current.conversation_id)
        else:
            current.pending_device_action = outcome.proposal; current.pending_confirmation = _proposal_pending(outcome.proposal)
            response = _response(intent, text=_copy(intent.response_language, "confirm", action=_action_label(action, value, intent.response_language), device=outcome.proposal.resolved_device), response_type=AssistantResponseType.CLARIFICATION, conversation_id=current.conversation_id, proposal=outcome.proposal)
        ASSISTANT_ACTION_PROPOSALS.labels(action.value, decision.value).inc()
    current.last_response = response; current.append_assistant_message(response.response_text)
    return response, current


class DeterministicActionGateway:
    """TEST_ONLY in-memory gateway with property isolation and idempotency."""

    def __init__(self, devices: list[dict[str, Any]] | None = None) -> None:
        self.devices = devices or []
        self._lock = RLock()
        self.proposals: dict[UUID, AssistantDeviceActionProposalV1] = {}
        self.results: dict[UUID, AssistantDeviceActionResultV1] = {}
        self.executions: list[AssistantDeviceActionResultV1] = []
        self.cancelled: set[UUID] = set()

    @staticmethod
    def _norm(value: Any) -> str:
        return re.sub(r"[^a-z0-9\u0600-\u06ff]", "", str(value or "").casefold())

    def _matches(self, proposal: AssistantDeviceActionProposalV1, context: AssistantToolContextV1) -> list[dict[str, Any]]:
        property_key = context.property_id or str(context.context_id)
        values = [item for item in self.devices if str(item.get("property_id", property_key)) == property_key]
        room = self._norm(proposal.resolved_room); device = self._norm(proposal.resolved_device)
        if room:
            def room_match(item: dict[str, Any]) -> bool:
                actual = self._norm(item.get("room") or item.get("room_name"))
                if room in actual or actual in room:
                    return True
                if ("صالون" in room or room in {"salon", "livingroom"}) and ("salon" in actual or "living" in actual):
                    return True
                return ("بيتالنعاس" in room or room in {"bedroom", "chambre"}) and "bedroom" in actual
            values = [item for item in values if room_match(item)]
        if device:
            def device_match(item: dict[str, Any]) -> bool:
                name = self._norm(item.get("display_name") or item.get("device"))
                dtype = self._norm(item.get("device_type"))
                return device in name or device in dtype or (
                    (device in {"daw", "ضو", "الضو", "light", "lumiere", "lumire", "نور"} or "ضو" in device or device.startswith("lumi")) and dtype in {"light", "lights"}
                    or (device in {"clim", "climatiseur", "مكيف", "ac"} and dtype in {"airconditioner", "air_conditioner"})
                    or (device in {"rideau", "curtain", "ريدو"} and dtype == "curtain")
                )
            values = [item for item in values if device_match(item)]
        return values

    def propose(self, proposal: AssistantDeviceActionProposalV1, context: AssistantToolContextV1) -> ActionProposalOutcome:
        if context.is_expired():
            return ActionProposalOutcome(outcome="BLOCKED", message="Assistant context expired")
        matches = self._matches(proposal, context)
        if not matches:
            return ActionProposalOutcome(outcome="NOT_FOUND", message="Device not found")
        if len(matches) > 1:
            return ActionProposalOutcome(outcome="AMBIGUOUS", candidates=[str(item.get("display_name") or item.get("device")) for item in matches[:10]], message="More than one device matches")
        item = matches[0]
        capabilities = {str(value).upper() for value in item.get("capabilities", [])}
        if proposal.capability.upper() not in capabilities:
            return ActionProposalOutcome(outcome="BLOCKED", message="Capability is not supported by this device")
        safe = proposal.model_copy(update={"resolved_room": str(item.get("room") or proposal.resolved_room), "resolved_device": str(item.get("display_name") or item.get("device") or proposal.resolved_device)})
        self.proposals[safe.proposal_id] = safe
        return ActionProposalOutcome(outcome="PROPOSED", proposal=safe)

    def confirm(self, proposal_id: UUID, context: AssistantToolContextV1) -> AssistantDeviceActionResultV1:
        with self._lock:
            if context.is_expired():
                raise ActionGatewayError("ASSISTANT_CONTEXT_EXPIRED")
            if proposal_id in self.results:
                ASSISTANT_ACTION_IDEMPOTENT_REPLAYS.inc()
                return self.results[proposal_id].model_copy(update={"result_status": DeviceActionResultStatus.ALREADY_EXECUTED})
            proposal = self.proposals.get(proposal_id)
            if proposal is None or proposal_id in self.cancelled:
                return AssistantDeviceActionResultV1(proposal_id=proposal_id, result_status=DeviceActionResultStatus.CANCELLED, device_reference="unknown", action=RequestedAction.TURN_OFF)
            if proposal.expires_at <= datetime.now(timezone.utc):
                return AssistantDeviceActionResultV1(proposal_id=proposal_id, result_status=DeviceActionResultStatus.EXPIRED, device_reference=proposal.resolved_device, action=proposal.normalized_action, value=proposal.normalized_value)
            matches = self._matches(proposal, context)
            if len(matches) != 1:
                return AssistantDeviceActionResultV1(proposal_id=proposal_id, result_status=DeviceActionResultStatus.BLOCKED, device_reference=proposal.resolved_device, action=proposal.normalized_action, value=proposal.normalized_value)
            item = matches[0]
            current_state = str(item.get("state", "UNKNOWN")).upper()
            target = "ON" if proposal.normalized_action == RequestedAction.TURN_ON else "OFF" if proposal.normalized_action == RequestedAction.TURN_OFF else None
            # Offline controllers cannot authoritatively confirm even if the
            # cached state happens to equal the requested target.
            result_status = DeviceActionResultStatus.CONTROLLER_OFFLINE if item.get("controller_online", True) is False else DeviceActionResultStatus.ALREADY_SATISFIED if target and current_state == target else DeviceActionResultStatus.DEVICE_CONFIRMED if item.get("physical_confirmed", False) else DeviceActionResultStatus.COMMAND_ACCEPTED
            result = AssistantDeviceActionResultV1(proposal_id=proposal_id, execution_id=f"test-exec-{proposal_id.hex}", result_status=result_status, device_reference=proposal.resolved_device, action=proposal.normalized_action, value=proposal.normalized_value, command_status="SUCCESS" if result_status in {DeviceActionResultStatus.DEVICE_CONFIRMED, DeviceActionResultStatus.ALREADY_SATISFIED} else "SENT", physical_outcome=result_status.value, correlation_id=proposal.correlation_id)
            self.results[proposal_id] = result; self.executions.append(result)
            ASSISTANT_ACTION_EXECUTIONS.labels(result_status.value).inc()
            if result_status in {DeviceActionResultStatus.CONTROLLER_OFFLINE, DeviceActionResultStatus.FAILED, DeviceActionResultStatus.BLOCKED}:
                ASSISTANT_ACTION_FAILURES.labels(result_status.value).inc()
            return result

    def cancel(self, proposal_id: UUID, context: AssistantToolContextV1) -> str:
        if context.is_expired():
            raise ActionGatewayError("ASSISTANT_CONTEXT_EXPIRED")
        if proposal_id in self.results:
            return "ALREADY_EXECUTED"
        self.cancelled.add(proposal_id)
        return "CANCELLED"


class SpringDeviceActionGateway:
    """HTTP adapter for the internal Spring proposal/confirmation boundary."""

    def __init__(self, base_url: str, service_token: SecretStr, timeout_seconds: float = 5.0, http_client: Any | None = None) -> None:
        if not base_url.startswith(("http://", "https://")):
            raise ValueError("AI_GATEWAY_BASE_URL_INVALID")
        if not service_token.get_secret_value():
            raise ValueError("AI_SERVICE_TOKEN_MISSING")
        self.base_url = base_url.rstrip("/"); self._token = service_token
        self.timeout_seconds = max(0.1, min(float(timeout_seconds), 30.0)); self._http_client = http_client

    def _post(self, route: str, payload: dict[str, Any]) -> dict[str, Any]:
        import httpx
        client = self._http_client or httpx
        try:
            headers = {"Authorization": f"Bearer {self._token.get_secret_value()}", "Accept": "application/json"}
            inject_trace_context(headers)
            response = client.post(f"{self.base_url}/internal/ai/v1/actions/{route}", json=payload, headers=headers, timeout=self.timeout_seconds)
            if response.status_code in (401, 403): raise ActionGatewayError("ASSISTANT_CONTEXT_FORBIDDEN")
            if response.status_code >= 500: raise ActionGatewayError("ACTION_GATEWAY_UNAVAILABLE")
            response.raise_for_status(); body = response.json()
            if not isinstance(body, dict): raise ActionGatewayError("ACTION_GATEWAY_INVALID_RESPONSE")
            return body
        except ActionGatewayError: raise
        except (httpx.TimeoutException, TimeoutError): raise ActionGatewayError("ACTION_GATEWAY_TIMEOUT")
        except Exception as error: raise ActionGatewayError("ACTION_GATEWAY_PROVIDER_ERROR") from error

    def propose(self, proposal: AssistantDeviceActionProposalV1, context: AssistantToolContextV1) -> ActionProposalOutcome:
        return ActionProposalOutcome.model_validate(self._post("proposals", {"contextId": str(context.context_id), "input": {"proposalId": str(proposal.proposal_id), "conversationId": str(proposal.conversation_id), "roomReference": proposal.resolved_room, "deviceReference": proposal.resolved_device, "capability": proposal.capability, "normalizedAction": proposal.normalized_action.value, "normalizedValue": proposal.normalized_value, "expiresAt": proposal.expires_at.isoformat(), "correlationId": proposal.correlation_id}}))

    def confirm(self, proposal_id: UUID, context: AssistantToolContextV1) -> AssistantDeviceActionResultV1:
        return AssistantDeviceActionResultV1.model_validate(self._post("confirm", {"contextId": str(context.context_id), "proposalId": str(proposal_id), "confirmed": True}))

    def cancel(self, proposal_id: UUID, context: AssistantToolContextV1) -> str:
        return str(self._post("cancel", {"contextId": str(context.context_id), "proposalId": str(proposal_id)}).get("status", "CANCELLED"))


__all__ = ["ACTION_API_VERSION", "POLICY_VERSION", "ActionGatewayError", "ActionProposalOutcome", "DeviceActionGateway", "DeviceActionPolicy", "DeterministicActionGateway", "SpringDeviceActionGateway", "normalize_action_request", "run_device_action_turn"]
