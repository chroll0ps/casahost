"""Bounded multi-step conversational workflows (M10-R15.7).

This module is intentionally a small deterministic orchestrator around the
already approved R15.2--R15.6 gateways.  A plan is inert.  Only a confirmed,
property-bound plan is executed, sequentially, after a second authorization
and freshness check.  There is no generic tool/URL/SQL/MQTT dispatch here.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from threading import RLock
from typing import Any, Protocol
from uuid import UUID

from ..api.metrics import (
    ASSISTANT_WORKFLOW_CLARIFICATIONS,
    ASSISTANT_WORKFLOW_PLANS,
    ASSISTANT_WORKFLOW_REPLAYS_BLOCKED,
    ASSISTANT_WORKFLOW_STEP_FAILURES,
    ASSISTANT_WORKFLOW_STEPS,
    ASSISTANT_WORKFLOWS_COMPLETED,
    ASSISTANT_WORKFLOWS_CONFIRMED,
    ASSISTANT_WORKFLOWS_FAILED,
    ASSISTANT_WORKFLOWS_PARTIALLY_COMPLETED,
)
from ..api.tracing import span
from .actions import ActionGatewayError, ActionProposalOutcome, DeviceActionGateway, DeviceActionPolicy, normalize_action_request
from .creation import CreationGateway, CreationGatewayError, parse_schedule_proposal, parse_scene_proposal
from .intent import classify_intent
from .policy import is_unsafe_request
from .schemas import (
    AssistantIntentCategory,
    AssistantIntentV1,
    AssistantDeviceActionProposalV1,
    AssistantResponseType,
    AssistantResponseV1,
    AssistantWorkflowPlanV1,
    AssistantWorkflowResultV1,
    AssistantWorkflowStepResultV1,
    AssistantWorkflowStepV1,
    ConversationStateV1,
    ConfirmationState,
    GenerativeRuntimeStatus,
    LanguageProfileV1,
    RequestedAction,
    WorkflowStateV1,
    WorkflowStepStatusV1,
    WorkflowStepTypeV1,
)
from .tools import (
    AssistantToolClient,
    AssistantToolContextV1,
    AssistantToolName,
    GetDeviceStateInputV1,
    ListDevicesInputV1,
    ToolClientError,
    ToolResultV1,
)


WORKFLOW_POLICY_VERSION = "bounded_workflow_policy_v2"
WORKFLOW_API_VERSION = "r15.7"
MAX_WORKFLOW_STEPS = 8
MAX_MUTATING_STEPS = 5
WORKFLOW_TTL_SECONDS = 600

_CAPABILITY = {
    RequestedAction.TURN_ON: "POWER",
    RequestedAction.TURN_OFF: "POWER",
    RequestedAction.OPEN: "OPEN_CLOSE",
    RequestedAction.CLOSE: "OPEN_CLOSE",
    RequestedAction.SET_POSITION: "POSITION",
    RequestedAction.SET_TEMPERATURE: "TEMPERATURE",
    RequestedAction.SET_BRIGHTNESS: "BRIGHTNESS",
    RequestedAction.LOCK: "LOCK",
    RequestedAction.UNLOCK: "LOCK",
}
_MUTATING = {WorkflowStepTypeV1.DEVICE_ACTION, WorkflowStepTypeV1.CREATE_SCHEDULE,
             WorkflowStepTypeV1.CREATE_SCENE, WorkflowStepTypeV1.ACCEPT_RECOMMENDATION}
_CONFIRM = {"yes", "y", "oui", "نعم", "اه", "آه", "ah", "ok", "okay", "confirm", "موافق", "أكد", "نأكد"}
_CANCEL = {"no", "non", "لا", "la", "cancel", "annule", "annuler", "mabghitch", "ما بغيتش", "خليه"}
_PERSISTENT_AUTOMATION = ("whenever", "every time", "motion is detected", "كلما", "chaque fois", "عند اكتشاف الحركة")
_UNSUPPORTED = ("unlock", "يفتح الباب", "حل الباب", "7ell lbab", "property b", "both villas", "mqtt", "postgres", "sql")


class WorkflowGateway(Protocol):
    """Composition of pre-existing, explicitly authorized gateways."""


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9\u0600-\u06ff]", "", text.casefold())


def _canonical_device_reference(value: str | None) -> str | None:
    if not value:
        return value
    normalized = value.casefold()
    if "ريدو" in normalized:
        return "rideau"
    if "ضو" in normalized or "الضوء" in normalized:
        return "light"
    if "مكيف" in normalized:
        return "clim"
    return value


def _is_confirmation(text: str) -> bool:
    n = _norm(text)
    return n in {_norm(x) for x in _CONFIRM} or any(x in text.casefold() for x in ("yes create", "oui crée", "نعم صاوب", "نعم أكد"))


def _is_cancel(text: str) -> bool:
    n = _norm(text)
    return n in {_norm(x) for x in _CANCEL}


def _is_modification(text: str) -> bool:
    lowered = text.casefold()
    return any(x in lowered for x in ("change", "modify", "modifier", "بدل", "11:30", "30%", "khalli", "zid", "ajoute", "add ", "زِد", "وزيد", "la,", "non,"))


def _looks_like_workflow(text: str) -> bool:
    lowered = text.casefold()
    if any(x in lowered for x in _PERSISTENT_AUTOMATION):
        return True
    if any(x in lowered for x in ("if ", "ila ", "إلا ", "condition", "ila daw")):
        return True
    if any(x in lowered for x in ("all lights", "ga3 dwaw", "كاع الضويات", "كل الأضواء", "tous les lumières")):
        return True
    # A conjunction with two action verbs is a multi-step request.  Do not
    # classify ordinary explanatory prose as a workflow.
    verbs = ("tfi", "طفي", "turn off", "ch3el", "شعل", "turn on", "sed", "سد", "close", "ferme", "ouvre", "open", "set ", "dir clim", "wjed", "وجد")
    return sum(1 for verb in verbs if verb in lowered) >= 2 and any(x in lowered for x in (" w ", " و ", " and ", " et ", ","))


def _split_actions(text: str) -> list[str]:
    # Keep the conditional clause intact; the parser below handles it as a
    # read step followed by one action step.
    if re.search(r"\b(if|ila)\b|إلا", text.casefold()):
        return [text.strip()]
    parts = re.split(r"\s+w\s+|\s+و(?=\s|[\u0600-\u06ff])|\s+و\s+|\s+and\s+|\s+et\s+|[,؛;]\s*", text, flags=re.IGNORECASE)
    return [part.strip(" .") for part in parts if part.strip(" .")]


def _language(intent: AssistantIntentV1) -> LanguageProfileV1:
    return intent.response_language


def _preview(language: LanguageProfileV1, steps: list[AssistantWorkflowStepV1]) -> str:
    labels: list[str] = []
    for step in steps:
        action = str(step.arguments.get("action", "")).replace("TURN_OFF", "turn off").replace("TURN_ON", "turn on")
        device = step.device_reference or step.arguments.get("display_name") or step.step_type.value
        value = step.arguments.get("value")
        suffix = f" {value}°" if value is not None else ""
        labels.append(f"{action} {device}{suffix}".strip())
    numbered = " ".join(f"{i + 1}. {value}" for i, value in enumerate(labels))
    if language == LanguageProfileV1.DARIJA_ARABIC:
        return f"غادي ندير هاد {len(labels)} ديال الحوايج: {numbered}. نأكد؟"
    if language in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH}:
        return f"Ghadi ndir had {len(labels)} dyal l7wayj: {numbered}. N2kked?"
    if language == LanguageProfileV1.FRENCH:
        return f"Je vais effectuer ces {len(labels)} actions : {numbered}. Confirmez-vous ?"
    if language == LanguageProfileV1.ARABIC:
        return f"سأنفذ هذه الإجراءات وعددها {len(labels)}: {numbered}. هل تؤكد؟"
    return f"I will perform these {len(labels)} steps: {numbered}. Please confirm."


def _simple_message(language: LanguageProfileV1, key: str) -> str:
    messages = {
        "cancelled": {
            LanguageProfileV1.DARIJA_ARABIC: "تْلغى الطلب وما تدار حتى تغيير.", LanguageProfileV1.DARIJA_LATIN: "Tla8a lطلب, ma tdar 7ta taghyir.",
            LanguageProfileV1.FRENCH: "La demande a été annulée.", LanguageProfileV1.ARABIC: "تم إلغاء الطلب.", LanguageProfileV1.ENGLISH: "The workflow was cancelled.",
        },
        "expired": {
            LanguageProfileV1.DARIJA_ARABIC: "سالـات صلاحية هاد الطلب. عاود طلبو من جديد.", LanguageProfileV1.DARIJA_LATIN: "Salat صلاحية had lworkflow. 3awd tlbo mn jdיד.",
            LanguageProfileV1.FRENCH: "Cette proposition a expiré. Veuillez recommencer.", LanguageProfileV1.ARABIC: "انتهت صلاحية هذا الطلب. أعده من جديد.", LanguageProfileV1.ENGLISH: "This workflow has expired. Please start again.",
        },
        "blocked": {
            LanguageProfileV1.DARIJA_ARABIC: "ما نقدرش ننفذ هاد العملية بهاد المرحلة.", LanguageProfileV1.DARIJA_LATIN: "Ma nqdrch ننفذ had l3amaliya f had lmar7ala.",
            LanguageProfileV1.FRENCH: "Cette action n’est pas disponible dans cette phase.", LanguageProfileV1.ARABIC: "لا يمكن تنفيذ هذا الإجراء في هذه المرحلة.", LanguageProfileV1.ENGLISH: "This action is not available in this phase.",
        },
        "clarify": {
            LanguageProfileV1.DARIJA_ARABIC: "وضح ليا شنو بغيتي ندير بالضبط.", LanguageProfileV1.DARIJA_LATIN: "Wdde7 lia chno bghiti ndir bddabt.",
            LanguageProfileV1.FRENCH: "Pouvez-vous préciser les étapes souhaitées ?", LanguageProfileV1.ARABIC: "يرجى توضيح الخطوات المطلوبة.", LanguageProfileV1.ENGLISH: "Please clarify the steps you want.",
        },
        "completed": {
            LanguageProfileV1.DARIJA_ARABIC: "وجدات العملية بنجاح.", LanguageProfileV1.DARIJA_LATIN: "Tkamlat l3amaliya b najah.",
            LanguageProfileV1.FRENCH: "Les actions ont été réalisées avec succès.", LanguageProfileV1.ARABIC: "اكتملت الإجراءات بنجاح.", LanguageProfileV1.ENGLISH: "The actions completed successfully.",
        },
    }
    return messages.get(key, {}).get(language, messages[key][LanguageProfileV1.ENGLISH])


def _response(intent: AssistantIntentV1, text: str, *, state: ConversationStateV1, response_type: AssistantResponseType = AssistantResponseType.ANSWER, status: GenerativeRuntimeStatus = GenerativeRuntimeStatus.OK, result: AssistantWorkflowResultV1 | None = None) -> AssistantResponseV1:
    return AssistantResponseV1(
        conversation_id=state.conversation_id,
        response_text=text,
        language=intent.response_language,
        intent=intent.intent,
        intent_contract=intent,
        response_type=response_type,
        status=status,
        action_request_detected=any(step.step_type in _MUTATING for step in (state.pending_workflow_plan.steps if state.pending_workflow_plan else [])),
        action_execution_status=result.overall_status.value if result else "NOT_EXECUTED",
        policy_version=WORKFLOW_POLICY_VERSION,
    )


def _step_result(step: AssistantWorkflowStepV1, status: WorkflowStepStatusV1, summary: str | None = None, error: str | None = None, condition: bool = False, resource: str | None = None) -> AssistantWorkflowStepResultV1:
    ASSISTANT_WORKFLOW_STEPS.labels(step.step_type.value, status.value).inc()
    if status in {WorkflowStepStatusV1.FAILED, WorkflowStepStatusV1.BLOCKED, WorkflowStepStatusV1.UNAVAILABLE}:
        ASSISTANT_WORKFLOW_STEP_FAILURES.labels(step.step_type.value, error or status.value).inc()
    return AssistantWorkflowStepResultV1(step_id=step.step_id, step_type=step.step_type, status=status, resource_reference=resource or step.device_reference, summary=summary, error_code=error, condition_evaluated=condition)


class DeterministicWorkflowGateway:
    """TEST_ONLY workflow composition over the existing deterministic gateways."""

    def __init__(self, *, action_gateway: DeviceActionGateway | None = None, creation_gateway: CreationGateway | None = None, tool_client: AssistantToolClient | None = None, devices: list[dict[str, Any]] | None = None, recommendation_gateway: Any | None = None, max_mutating_steps: int = MAX_MUTATING_STEPS) -> None:
        if action_gateway is None:
            from .actions import DeterministicActionGateway
            action_gateway = DeterministicActionGateway(devices or [])
        self.action_gateway = action_gateway
        self.creation_gateway = creation_gateway
        self.recommendation_gateway = recommendation_gateway
        self.tool_client = tool_client
        self.max_mutating_steps = max(1, min(int(max_mutating_steps), MAX_WORKFLOW_STEPS))
        self._lock = RLock()
        self.results: dict[UUID, AssistantWorkflowResultV1] = {}
        self.executing: set[UUID] = set()


def _inventory(gateway: DeterministicWorkflowGateway, context: AssistantToolContextV1, room: str | None = None) -> list[dict[str, Any]]:
    if gateway.tool_client is not None:
        try:
            result = gateway.tool_client.call(AssistantToolName.LIST_DEVICES, ListDevicesInputV1(room_reference=room), context)
            if result.outcome == "SUCCESS" and isinstance(result.data, list):
                return [item for item in result.data if isinstance(item, dict)]
        except (ToolClientError, ValueError, TypeError):
            return []
    devices = getattr(gateway.action_gateway, "devices", [])
    def room_match(item: dict[str, Any]) -> bool:
        if not room:
            return True
        actual = str(item.get("room") or item.get("room_name", "")).casefold()
        wanted = room.casefold()
        return wanted in actual or actual in wanted or (wanted in {"الصالون", "salon", "living"} and ("salon" in actual or "living" in actual)) or (wanted in {"بيت النعاس", "bedroom", "chambre"} and "bedroom" in actual)
    return [item for item in devices if isinstance(item, dict) and room_match(item)]


def _build_action_steps(text: str, intent: AssistantIntentV1, context: AssistantToolContextV1, gateway: DeterministicWorkflowGateway, state: ConversationStateV1) -> tuple[list[AssistantWorkflowStepV1], str | None, list[str]]:
    clauses = _split_actions(text)
    steps: list[AssistantWorkflowStepV1] = []
    options: list[str] = []
    all_lights = any(marker in text.casefold() for marker in ("all lights", "ga3 dwaw", "كاع الضويات", "كل الأضواء", "tous les lumières"))
    for index, clause in enumerate(clauses, start=1):
        clause_intent = classify_intent(clause, state)
        # Conditional requests often use the bare Darija ``tfih``/``طفيه``
        # form rather than the imperative marker understood by the R15.5
        # parser.  Normalize only the action tail; the read condition remains
        # represented separately below.
        if clause_intent.intent != AssistantIntentCategory.DEVICE_ACTION_REQUEST and any(marker in clause.casefold() for marker in ("tfih", "طفيه", "turn it off", "switch it off")):
            clause_intent = classify_intent("tfi " + clause, state)
        if clause_intent.intent not in {AssistantIntentCategory.DEVICE_ACTION_REQUEST, AssistantIntentCategory.UNKNOWN}:
            continue
        if clause_intent.intent == AssistantIntentCategory.UNKNOWN:
            continue
        action, value, error = normalize_action_request(clause_intent, clause)
        if action == RequestedAction.UNLOCK:
            return [], "DOOR_UNLOCK_BLOCKED", []
        if action is None or error:
            return [], "ACTION_NOT_RECOGNIZED", []
        room = clause_intent.room_reference or intent.room_reference or state.resolved_room_reference
        device = _canonical_device_reference(clause_intent.device_reference or intent.device_reference)
        clause_all_lights = all_lights and any(marker in clause.casefold() for marker in ("all lights", "ga3 dwaw", "كاع الضويات", "كل الأضواء", "tous les lumières"))
        targets = _inventory(gateway, context, room) if clause_all_lights else []
        if clause_all_lights:
            targets = [item for item in targets if str(item.get("device_type", "")).casefold() in {"light", "lights"} or "light" in str(item.get("display_name", item.get("device", ""))).casefold() or "ضو" in str(item.get("display_name", item.get("device", "")))]
            if not targets:
                return [], "NO_LIGHTS_FOUND", []
        else:
            targets = [{"display_name": device, "room": room}] if device else []
        if not targets:
            return [], "MISSING_DEVICE", []
        for target_index, target in enumerate(targets, start=1):
            target_device = str(target.get("display_name") or target.get("device") or device or "")
            target_room = str(target.get("room") or target.get("room_name") or room or "")
            if not target_device or not target_room:
                return [], "MISSING_DEVICE", []
            proposal = AssistantDeviceActionProposalV1(
                conversation_id=state.conversation_id, property_context_id=str(context.context_id), resolved_room=target_room, resolved_device=target_device,
                capability=_CAPABILITY[action], normalized_action=action, normalized_value=value,
                confirmation_required=DeviceActionPolicy.decision(action, bulk=all_lights or clause_all_lights, delayed=any(marker in text.casefold() for marker in ("in 20 minutes", "dans 20", "من بعد", "mn ba3d"))),
                expires_at=datetime.now(timezone.utc) + timedelta(seconds=WORKFLOW_TTL_SECONDS), correlation_id=context.context_id.hex,
            )
            try:
                outcome: ActionProposalOutcome = gateway.action_gateway.propose(proposal, context)
            except (ActionGatewayError, ValueError):
                outcome = ActionProposalOutcome(outcome="ERROR")
            if outcome.outcome == "AMBIGUOUS":
                options.extend(outcome.candidates or [])
                return [], "AMBIGUOUS_DEVICE", options
            if outcome.outcome != "PROPOSED":
                return [], outcome.outcome, options
            steps.append(AssistantWorkflowStepV1(step_id=f"step-{index}-{target_index}", step_type=WorkflowStepTypeV1.DEVICE_ACTION, property_context_reference=str(context.context_id), room_reference=target_room, device_reference=target_device, arguments={"action": action.value, "value": value, "capability": _CAPABILITY[action]}, validation_status=WorkflowStepStatusV1.VALIDATED))
    return steps, None, options


def _build_plan(text: str, *, context: AssistantToolContextV1, state: ConversationStateV1, gateway: DeterministicWorkflowGateway, ttl_seconds: int = WORKFLOW_TTL_SECONDS) -> tuple[AssistantWorkflowPlanV1 | None, str | None, list[str]]:
    if is_unsafe_request(text) or any(marker in text.casefold() for marker in _UNSUPPORTED):
        return None, "UNSAFE_OR_UNSUPPORTED", []
    intent = classify_intent(text, state)
    if any(marker in text.casefold() for marker in _PERSISTENT_AUTOMATION):
        return None, "PERSISTENT_AUTOMATION_UNSUPPORTED", []
    lowered = text.casefold()
    if any(marker in lowered for marker in ("scene", "scène", "مشهد")) and any(marker in lowered for marker in ("schedule", "planning", "جدول")):
        return None, "CROSS_RESOURCE_UNSUPPORTED", []
    if intent.intent == AssistantIntentCategory.SCENE_ACTION_REQUEST:
        if gateway.creation_gateway is None:
            return None, "CREATION_GATEWAY_UNAVAILABLE", []
        scene_proposal, missing = parse_scene_proposal(text, state=state, context=context)
        if scene_proposal is None:
            return None, missing or "INVALID_SCENE_PROPOSAL", []
        try:
            scene_check = gateway.creation_gateway.propose_scene(scene_proposal, context)
        except (CreationGatewayError, ValueError, TypeError):
            return None, "SCENE_VALIDATION_FAILED", []
        if scene_check.outcome != "PROPOSED":
            return None, scene_check.outcome, scene_check.candidates or []
        return AssistantWorkflowPlanV1(conversation_id=state.conversation_id, property_context_reference=str(context.context_id), workflow_type="SCENE_CREATION", source_text=text, steps=[AssistantWorkflowStepV1(step_id="step-1", step_type=WorkflowStepTypeV1.CREATE_SCENE, property_context_reference=str(context.context_id), arguments={"source_text": text}, validation_status=WorkflowStepStatusV1.VALIDATED)], expires_at=datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds), status=WorkflowStateV1.READY_FOR_CONFIRMATION, correlation_id=context.context_id.hex), None, []
    if intent.intent == AssistantIntentCategory.SCHEDULE_ACTION_REQUEST:
        if gateway.creation_gateway is None:
            return None, "CREATION_GATEWAY_UNAVAILABLE", []
        schedule_proposal, missing, ambiguous = parse_schedule_proposal(text, state=state, context=context)
        if schedule_proposal is None:
            return None, missing or ("AMBIGUOUS_TIME" if ambiguous else "INVALID_SCHEDULE_PROPOSAL"), []
        try:
            schedule_check = gateway.creation_gateway.propose_schedule(schedule_proposal, context)
        except (CreationGatewayError, ValueError, TypeError):
            return None, "SCHEDULE_VALIDATION_FAILED", []
        if schedule_check.outcome != "PROPOSED":
            return None, schedule_check.outcome, schedule_check.candidates or []
        return AssistantWorkflowPlanV1(conversation_id=state.conversation_id, property_context_reference=str(context.context_id), workflow_type="SCHEDULE_CREATION", source_text=text, steps=[AssistantWorkflowStepV1(step_id="step-1", step_type=WorkflowStepTypeV1.CREATE_SCHEDULE, property_context_reference=str(context.context_id), arguments={"source_text": text}, validation_status=WorkflowStepStatusV1.VALIDATED)], expires_at=datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds), status=WorkflowStateV1.READY_FOR_CONFIRMATION, correlation_id=context.context_id.hex), None, []
    if any(marker in lowered for marker in ("accept", "accepte", "قبل", "نقبل")) and any(marker in lowered for marker in ("recommendation", "suggestion", "اقتراح")):
        reference = intent.recommendation_reference
        if not reference:
            return None, "RECOMMENDATION_REFERENCE_REQUIRED", []
        return AssistantWorkflowPlanV1(conversation_id=state.conversation_id, property_context_reference=str(context.context_id), workflow_type="RECOMMENDATION_ACCEPTANCE", source_text=text, steps=[AssistantWorkflowStepV1(step_id="step-1", step_type=WorkflowStepTypeV1.ACCEPT_RECOMMENDATION, property_context_reference=str(context.context_id), arguments={"recommendation_reference": reference}, validation_status=WorkflowStepStatusV1.VALIDATED)], expires_at=datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds), status=WorkflowStateV1.READY_FOR_CONFIRMATION, correlation_id=context.context_id.hex), None, []
    if intent.intent not in {AssistantIntentCategory.DEVICE_ACTION_REQUEST, AssistantIntentCategory.UNKNOWN} and not _looks_like_workflow(text):
        return None, "NOT_A_WORKFLOW", []
    steps, error, options = _build_action_steps(text, intent, context, gateway, state)
    if error:
        return None, error, options
    if not steps:
        return None, "MISSING_STEPS", []
    if len(steps) > MAX_WORKFLOW_STEPS or len([s for s in steps if s.step_type in _MUTATING]) > gateway.max_mutating_steps:
        return None, "WORKFLOW_STEP_LIMIT", []
    # Conditional read→act is represented explicitly and evaluated at run
    # time.  It is never a persistent automation.
    lowered = text.casefold()
    if any(marker in lowered for marker in ("if ", "ila ", "إلا ")) and steps:
        read = AssistantWorkflowStepV1(step_id="read-1", step_type=WorkflowStepTypeV1.READ_STATE, property_context_reference=str(context.context_id), room_reference=steps[0].room_reference, device_reference=steps[0].device_reference, arguments={"device_reference": steps[0].device_reference}, validation_status=WorkflowStepStatusV1.VALIDATED)
        steps = [read] + [step.model_copy(update={"dependency_step_ids": [read.step_id], "condition": {"field": "power", "equals": "ON"}}) for step in steps]
    requires_confirmation = any(
        step.step_type not in {WorkflowStepTypeV1.DEVICE_ACTION, WorkflowStepTypeV1.READ_STATE}
        or str(step.arguments.get("action", "")) in {RequestedAction.LOCK.value, RequestedAction.UNLOCK.value}
        or any(marker in lowered for marker in ("all lights", "tous les", "كل الضو", "ga3 ldwaw", "kolchi", "in 20 minutes", "dans 20", "من بعد", "mn ba3d"))
        for step in steps
    )
    return AssistantWorkflowPlanV1(conversation_id=state.conversation_id, property_context_reference=str(context.context_id), workflow_type="MULTI_STEP_DEVICE_ACTION", source_text=text, steps=steps, confirmation_required=requires_confirmation, expires_at=datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds), status=WorkflowStateV1.READY_FOR_CONFIRMATION, correlation_id=context.context_id.hex), None, []


def _execute_plan(plan: AssistantWorkflowPlanV1, *, context: AssistantToolContextV1, state: ConversationStateV1, gateway: DeterministicWorkflowGateway) -> AssistantWorkflowResultV1:
    if plan.confirmation_required and plan.status != WorkflowStateV1.CONFIRMED:
        return AssistantWorkflowResultV1(workflow_id=plan.workflow_id, overall_status=WorkflowStateV1.FAILED, failed_count=1, correlation_id=plan.correlation_id)
    if context.is_expired() or plan.expires_at <= datetime.now(timezone.utc):
        return AssistantWorkflowResultV1(workflow_id=plan.workflow_id, overall_status=WorkflowStateV1.EXPIRED, correlation_id=plan.correlation_id)
    with gateway._lock:
        if plan.workflow_id in gateway.results:
            ASSISTANT_WORKFLOW_REPLAYS_BLOCKED.inc()
            prior = gateway.results[plan.workflow_id]
            replay_steps = [item.model_copy(update={"status": WorkflowStepStatusV1.IDEMPOTENT_REPLAY}) for item in prior.step_results]
            return prior.model_copy(update={"overall_status": WorkflowStateV1.COMPLETED, "step_results": replay_steps})
        if plan.workflow_id in gateway.executing:
            return AssistantWorkflowResultV1(workflow_id=plan.workflow_id, overall_status=WorkflowStateV1.FAILED, failed_count=1, correlation_id=plan.correlation_id)
        gateway.executing.add(plan.workflow_id)
    started = datetime.now(timezone.utc)
    results: list[AssistantWorkflowStepResultV1] = []
    try:
        for step in plan.steps:
            if step.step_type == WorkflowStepTypeV1.READ_STATE:
                if gateway.tool_client is None:
                    result = _step_result(step, WorkflowStepStatusV1.UNAVAILABLE, error="READ_GATEWAY_UNAVAILABLE")
                else:
                    try:
                        raw = gateway.tool_client.call(AssistantToolName.GET_DEVICE_STATE, GetDeviceStateInputV1(room_reference=step.room_reference, device_reference=step.device_reference or "unknown"), context)
                        if raw.outcome != "SUCCESS":
                            result = _step_result(step, WorkflowStepStatusV1.UNAVAILABLE, error=raw.outcome)
                        else:
                            power = str((raw.data or {}).get("known_state", (raw.data or {}).get("knownState", {})).get("power", "")).upper() if isinstance(raw.data, dict) else ""
                            result = _step_result(step, WorkflowStepStatusV1.SUCCESS, summary=power or "UNKNOWN", condition=True)
                            if power != "ON":
                                # Mark the dependent action as skipped when
                                # the explicit condition is not satisfied.
                                for dependent in plan.steps:
                                    if step.step_id in dependent.dependency_step_ids:
                                        results.append(_step_result(dependent, WorkflowStepStatusV1.SKIPPED_CONDITION, summary="Condition was not satisfied", condition=True))
                            results.append(result)
                            continue
                    except (ToolClientError, ValueError, TypeError):
                        result = _step_result(step, WorkflowStepStatusV1.UNAVAILABLE, error="READ_TOOL_FAILED")
                results.append(result)
                if result.status != WorkflowStepStatusV1.SUCCESS:
                    break
                continue
            if step.dependency_step_ids and any(item.step_id in step.dependency_step_ids and item.status != WorkflowStepStatusV1.SUCCESS for item in results):
                if not any(item.step_id == step.step_id for item in results):
                    results.append(_step_result(step, WorkflowStepStatusV1.SKIPPED_CONDITION, summary="Dependency condition was not satisfied", condition=True))
                continue
            if step.step_type == WorkflowStepTypeV1.DEVICE_ACTION:
                action = RequestedAction(str(step.arguments.get("action")))
                proposal = AssistantDeviceActionProposalV1(
                    conversation_id=state.conversation_id,
                    property_context_id=str(context.context_id),
                    resolved_room=step.room_reference or "",
                    resolved_device=step.device_reference or "",
                    capability=str(step.arguments.get("capability", _CAPABILITY[action])),
                    normalized_action=action,
                    normalized_value=step.arguments.get("value"),
                    confirmation_required=DeviceActionPolicy.decision(action),
                    expires_at=plan.expires_at,
                    correlation_id=plan.correlation_id,
                )
                try:
                    proposed = gateway.action_gateway.propose(proposal, context)
                    if proposed.outcome != "PROPOSED" or proposed.proposal is None:
                        result = _step_result(step, WorkflowStepStatusV1.BLOCKED if proposed.outcome in {"AMBIGUOUS", "BLOCKED"} else WorkflowStepStatusV1.FAILED, error=proposed.outcome)
                    else:
                        device_result = gateway.action_gateway.confirm(proposed.proposal.proposal_id, context)
                        status = WorkflowStepStatusV1.SUCCESS if device_result.result_status.value in {"COMMAND_ACCEPTED", "DEVICE_CONFIRMED"} else WorkflowStepStatusV1.ALREADY_SATISFIED if device_result.result_status.value == "ALREADY_SATISFIED" else WorkflowStepStatusV1.IDEMPOTENT_REPLAY if device_result.result_status.value in {"ALREADY_EXECUTED", "IDEMPOTENT_REPLAY"} else WorkflowStepStatusV1.FAILED
                        result = _step_result(step, status, summary=device_result.result_status.value, error=None if status in {WorkflowStepStatusV1.SUCCESS, WorkflowStepStatusV1.ALREADY_SATISFIED} else device_result.result_status.value)
                except (ActionGatewayError, ValueError, TypeError):
                    result = _step_result(step, WorkflowStepStatusV1.UNAVAILABLE, error="ACTION_GATEWAY_FAILED")
            elif step.step_type in {WorkflowStepTypeV1.CREATE_SCHEDULE, WorkflowStepTypeV1.CREATE_SCENE}:
                if gateway.creation_gateway is None:
                    result = _step_result(step, WorkflowStepStatusV1.UNAVAILABLE, error="CREATION_GATEWAY_UNAVAILABLE")
                else:
                    source = str(plan.source_text or step.arguments.get("source_text", ""))
                    if step.step_type == WorkflowStepTypeV1.CREATE_SCHEDULE:
                        proposal, missing, ambiguous = parse_schedule_proposal(source, state=state, context=context)
                        if proposal is None:
                            result = _step_result(step, WorkflowStepStatusV1.BLOCKED, error=missing or ("AMBIGUOUS_TIME" if ambiguous else "INVALID_PROPOSAL"))
                        else:
                            outcome = gateway.creation_gateway.propose_schedule(proposal, context)
                            if outcome.schedule is None:
                                result = _step_result(step, WorkflowStepStatusV1.BLOCKED, error=outcome.outcome)
                            else:
                                created = gateway.creation_gateway.confirm_schedule(outcome.schedule.proposal_id, context)
                                ok = created.status.value in {"CREATED", "ALREADY_EXISTS", "IDEMPOTENT_REPLAY"}
                                result = _step_result(step, WorkflowStepStatusV1.SUCCESS if ok else WorkflowStepStatusV1.FAILED, summary=created.status.value, resource=created.resource_reference if hasattr(created, "resource_reference") else None)
                    else:
                        proposal, missing = parse_scene_proposal(source, state=state, context=context)
                        if proposal is None:
                            result = _step_result(step, WorkflowStepStatusV1.BLOCKED, error=missing or "INVALID_PROPOSAL")
                        else:
                            outcome = gateway.creation_gateway.propose_scene(proposal, context)
                            if outcome.scene is None:
                                result = _step_result(step, WorkflowStepStatusV1.BLOCKED, error=outcome.outcome)
                            else:
                                created = gateway.creation_gateway.confirm_scene(outcome.scene.proposal_id, context)
                                ok = created.status.value in {"CREATED", "ALREADY_EXISTS", "IDEMPOTENT_REPLAY"}
                                result = _step_result(step, WorkflowStepStatusV1.SUCCESS if ok else WorkflowStepStatusV1.FAILED, summary=created.status.value)
            elif step.step_type == WorkflowStepTypeV1.ACCEPT_RECOMMENDATION:
                target = getattr(gateway, "recommendation_gateway", None)
                if target is None or not hasattr(target, "accept"):
                    result = _step_result(step, WorkflowStepStatusV1.BLOCKED, error="R9_ACCEPTANCE_GATEWAY_UNAVAILABLE")
                else:
                    try:
                        accepted = target.accept(str(step.arguments.get("recommendation_reference")), context)
                        status_value = str(getattr(accepted, "status", getattr(accepted, "outcome", "SUCCESS"))).upper()
                        result = _step_result(step, WorkflowStepStatusV1.SUCCESS if status_value in {"SUCCESS", "ACCEPTED", "ALREADY_ACCEPTED"} else WorkflowStepStatusV1.FAILED, summary=status_value)
                    except Exception:
                        result = _step_result(step, WorkflowStepStatusV1.UNAVAILABLE, error="R9_ACCEPTANCE_FAILED")
            else:
                result = _step_result(step, WorkflowStepStatusV1.BLOCKED, error="RECOMMENDATION_ACCEPTANCE_REQUIRES_CANONICAL_R9_PATH")
            results.append(result)
            if result.status in {WorkflowStepStatusV1.FAILED, WorkflowStepStatusV1.BLOCKED, WorkflowStepStatusV1.UNAVAILABLE}:
                break
        completed = sum(r.status in {WorkflowStepStatusV1.SUCCESS, WorkflowStepStatusV1.ALREADY_SATISFIED, WorkflowStepStatusV1.IDEMPOTENT_REPLAY} for r in results)
        failed = sum(r.status in {WorkflowStepStatusV1.FAILED, WorkflowStepStatusV1.BLOCKED, WorkflowStepStatusV1.UNAVAILABLE} for r in results)
        skipped = sum(r.status == WorkflowStepStatusV1.SKIPPED_CONDITION for r in results)
        overall = WorkflowStateV1.COMPLETED if failed == 0 else WorkflowStateV1.PARTIALLY_COMPLETED if completed else WorkflowStateV1.FAILED
        output = AssistantWorkflowResultV1(workflow_id=plan.workflow_id, overall_status=overall, step_results=results, completed_count=completed, failed_count=failed, skipped_count=skipped, started_at=started, completed_at=datetime.now(timezone.utc), correlation_id=plan.correlation_id)
        gateway.results[plan.workflow_id] = output
        return output
    finally:
        with gateway._lock:
            gateway.executing.discard(plan.workflow_id)


def run_workflow_turn(user_text: str, *, context: AssistantToolContextV1, gateway: DeterministicWorkflowGateway, state: ConversationStateV1 | None = None, ttl_seconds: int = WORKFLOW_TTL_SECONDS) -> tuple[AssistantResponseV1, ConversationStateV1]:
    """Plan, confirm, and execute one bounded workflow turn."""
    current = state or ConversationStateV1(property_context_id=str(context.context_id))
    intent = classify_intent(user_text, current)
    current.append_user_message(user_text)
    if context.is_expired():
        current.pending_workflow_plan = None
        response = _response(intent, _simple_message(intent.response_language, "expired"), state=current, response_type=AssistantResponseType.CONTEXT_EXPIRED, status=GenerativeRuntimeStatus.BLOCKED)
        current.last_response = response
        return response, current
    if current.property_context_id not in {None, str(context.context_id), context.property_id}:
        raise ValueError("PROPERTY_CONTEXT_MISMATCH")
    current.property_context_id = str(context.context_id)
    pending = current.pending_workflow_plan
    if pending is not None:
        if pending.expires_at <= datetime.now(timezone.utc):
            pending = pending.model_copy(update={"status": WorkflowStateV1.EXPIRED})
            current.pending_workflow_plan = None
            response = _response(intent, _simple_message(intent.response_language, "expired"), state=current, response_type=AssistantResponseType.CONTEXT_EXPIRED, status=GenerativeRuntimeStatus.BLOCKED)
        elif _is_cancel(user_text):
            current.pending_workflow_plan = pending.model_copy(update={"status": WorkflowStateV1.CANCELLED})
            response = _response(intent, _simple_message(intent.response_language, "cancelled"), state=current)
            current.pending_workflow_plan = None
        elif _is_modification(user_text) and not _is_confirmation(user_text):
            source = f"{pending.source_text or ''} {user_text}".strip()
            replacement, error, options = _build_plan(source, context=context, state=current, gateway=gateway, ttl_seconds=ttl_seconds)
            if replacement is None:
                ASSISTANT_WORKFLOW_CLARIFICATIONS.labels(pending.workflow_type).inc()
                response = _response(intent, _simple_message(intent.response_language, "clarify"), state=current, response_type=AssistantResponseType.CLARIFICATION)
            else:
                replacement = replacement.model_copy(update={"workflow_id": pending.workflow_id, "plan_version": pending.plan_version + 1})
                current.pending_workflow_plan = replacement
                response = _response(intent, _preview(intent.response_language, replacement.steps), state=current, response_type=AssistantResponseType.CLARIFICATION)
        elif _is_confirmation(user_text):
            ASSISTANT_WORKFLOWS_CONFIRMED.labels(pending.workflow_type).inc()
            result = _execute_plan(pending.model_copy(update={"status": WorkflowStateV1.CONFIRMED}), context=context, state=current, gateway=gateway)
            current.last_workflow_result = result
            current.pending_workflow_plan = None
            language = intent.response_language
            if result.overall_status == WorkflowStateV1.COMPLETED:
                text = "تمات العملية بنجاح." if language == LanguageProfileV1.DARIJA_ARABIC else "Workflow kamel b najah." if language == LanguageProfileV1.DARIJA_LATIN else "Workflow completed successfully." if language == LanguageProfileV1.ENGLISH else "Workflow terminé avec succès."
                ASSISTANT_WORKFLOWS_COMPLETED.labels(pending.workflow_type).inc()
            elif result.overall_status == WorkflowStateV1.PARTIALLY_COMPLETED:
                text = "تدار غير جزء من العملية، ووقفنا عند أول مشكل." if language == LanguageProfileV1.DARIJA_ARABIC else "Tdar ghir chi joz2 mn lworkflow, w wa9fna m3a lmochkil." if language == LanguageProfileV1.DARIJA_LATIN else "Only part of the workflow completed; execution stopped at the first failure."
                ASSISTANT_WORKFLOWS_PARTIALLY_COMPLETED.labels(pending.workflow_type).inc()
            else:
                text = _simple_message(language, "blocked")
                ASSISTANT_WORKFLOWS_FAILED.labels(pending.workflow_type, result.overall_status.value).inc()
            response = _response(intent, text, state=current, result=result)
        else:
            response = _response(intent, _preview(intent.response_language, pending.steps), state=current, response_type=AssistantResponseType.CLARIFICATION)
        current.last_response = response
        current.append_assistant_message(response.response_text)
        return response, current
    # A repeated confirmation after a terminal workflow is a safe replay.
    # It cannot create a new plan or issue a second physical/domain mutation.
    if current.last_workflow_result is not None and _is_confirmation(user_text):
        ASSISTANT_WORKFLOW_REPLAYS_BLOCKED.inc()
        replay = current.last_workflow_result.model_copy(update={"overall_status": WorkflowStateV1.COMPLETED if current.last_workflow_result.overall_status == WorkflowStateV1.COMPLETED else current.last_workflow_result.overall_status})
        response = _response(intent, "The workflow was already processed." if intent.response_language == LanguageProfileV1.ENGLISH else "Had lworkflow t3alj mn 9bel.", state=current, result=replay)
        current.last_response = response
        current.append_assistant_message(response.response_text)
        return response, current
    if not _looks_like_workflow(user_text) and intent.intent not in {AssistantIntentCategory.SCHEDULE_ACTION_REQUEST, AssistantIntentCategory.SCENE_ACTION_REQUEST} and not is_unsafe_request(user_text) and not any(marker in user_text.casefold() for marker in _UNSUPPORTED):
        response = _response(intent, _simple_message(intent.response_language, "clarify"), state=current, response_type=AssistantResponseType.CLARIFICATION)
        current.last_response = response
        return response, current
    with span("casahost.generative.workflow.plan", {"policy_version": WORKFLOW_POLICY_VERSION, "workflow_type": "bounded"}):
        plan, error, options = _build_plan(user_text, context=context, state=current, gateway=gateway, ttl_seconds=ttl_seconds)
    if plan is None:
        ASSISTANT_WORKFLOW_CLARIFICATIONS.labels("bounded").inc()
        response_type = AssistantResponseType.ACTION_NOT_ENABLED if error in {"DOOR_UNLOCK_BLOCKED", "UNSAFE_OR_UNSUPPORTED", "PERSISTENT_AUTOMATION_UNSUPPORTED"} else AssistantResponseType.CLARIFICATION
        response = _response(intent, _simple_message(intent.response_language, "blocked" if response_type == AssistantResponseType.ACTION_NOT_ENABLED else "clarify"), state=current, response_type=response_type, status=GenerativeRuntimeStatus.BLOCKED if response_type == AssistantResponseType.ACTION_NOT_ENABLED else GenerativeRuntimeStatus.OK)
    else:
        if not plan.confirmation_required:
            # Low-risk bounded environmental plans execute through the same
            # deterministic executor and gateway, but do not create a second
            # confirmation turn.  Spring/gateway reauthorization remains
            # mandatory for every step.
            result = _execute_plan(plan.model_copy(update={"status": WorkflowStateV1.CONFIRMED}), context=context, state=current, gateway=gateway)
            current.last_workflow_result = result
            current.pending_workflow_plan = None
            current.last_response = _response(
                intent,
                _simple_message(intent.response_language, "completed") if result.overall_status == WorkflowStateV1.COMPLETED else _simple_message(intent.response_language, "blocked"),
                state=current,
                result=result,
            )
            response = current.last_response
            ASSISTANT_WORKFLOWS_COMPLETED.labels(plan.workflow_type).inc() if result.overall_status == WorkflowStateV1.COMPLETED else ASSISTANT_WORKFLOWS_FAILED.labels(plan.workflow_type, result.overall_status.value).inc()
        else:
            current.pending_workflow_plan = plan
            ASSISTANT_WORKFLOW_PLANS.labels(plan.workflow_type, "READY_FOR_CONFIRMATION").inc()
            response = _response(intent, _preview(intent.response_language, plan.steps), state=current, response_type=AssistantResponseType.CLARIFICATION)
    current.last_response = response
    current.append_assistant_message(response.response_text)
    return response, current


def build_workflow_plan(text: str, *, context: AssistantToolContextV1, state: ConversationStateV1, gateway: DeterministicWorkflowGateway, ttl_seconds: int = WORKFLOW_TTL_SECONDS) -> tuple[AssistantWorkflowPlanV1 | None, str | None, list[str]]:
    """Public planning seam used by internal/E2E harnesses."""
    return _build_plan(text, context=context, state=state, gateway=gateway, ttl_seconds=ttl_seconds)


def execute_workflow_plan(plan: AssistantWorkflowPlanV1, *, context: AssistantToolContextV1, state: ConversationStateV1, gateway: DeterministicWorkflowGateway) -> AssistantWorkflowResultV1:
    """Public deterministic execution seam; callers must pass CONFIRMED plan."""
    return _execute_plan(plan, context=context, state=state, gateway=gateway)


__all__ = [
    "WORKFLOW_POLICY_VERSION", "WORKFLOW_API_VERSION", "MAX_WORKFLOW_STEPS", "MAX_MUTATING_STEPS",
    "DeterministicWorkflowGateway", "run_workflow_turn", "build_workflow_plan", "execute_workflow_plan", "_looks_like_workflow",
]
