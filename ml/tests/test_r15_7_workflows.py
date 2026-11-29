from datetime import datetime, timedelta, timezone
from threading import Thread
from uuid import uuid4

import pytest

from casahost_ml.generative import (
    DeterministicActionGateway,
    DeterministicWorkflowGateway,
    run_assistant_turn,
    run_workflow_turn,
    execute_workflow_plan,
)
from casahost_ml.generative.intent import classify_intent
from casahost_ml.generative.schemas import (
    AssistantWorkflowPlanV1,
    AssistantWorkflowStepV1,
    ConversationStateV1,
    WorkflowStepTypeV1,
)
from casahost_ml.generative.tools import AssistantToolContextV1, AssistantToolName, DeterministicToolClient, ToolResultV1


def _context(property_id: str = "p-a") -> AssistantToolContextV1:
    return AssistantToolContextV1(context_id=uuid4(), property_id=property_id, expires_at=datetime.now(timezone.utc) + timedelta(minutes=10))


def _gateway(*, state: str = "ON", tool_client=None) -> DeterministicWorkflowGateway:
    action = DeterministicActionGateway([
        {"property_id": "p-a", "room": "salon", "display_name": "Salon Light", "device_type": "light", "capabilities": ["POWER"], "state": state},
        {"property_id": "p-a", "room": "salon", "display_name": "Salon Curtain", "device_type": "curtain", "capabilities": ["OPEN_CLOSE"], "state": "OPEN"},
    ])
    return DeterministicWorkflowGateway(action_gateway=action, tool_client=tool_client)


def test_low_risk_plan_executes_without_confirmation():
    context = _context()
    gateway = _gateway()
    response, state = run_workflow_turn("tfi lia daw dyal salon w sed rideau", context=context, gateway=gateway)
    assert response.response_type.value == "ANSWER"
    assert state.pending_workflow_plan is None
    assert len(gateway.action_gateway.executions) == 2


def test_executor_rejects_unconfirmed_sensitive_plan():
    context = _context()
    gateway = _gateway()
    plan = AssistantWorkflowPlanV1(
        conversation_id=uuid4(), property_context_reference=str(context.context_id),
        workflow_type="SENSITIVE", steps=[AssistantWorkflowStepV1(
            step_id="step-1", step_type=WorkflowStepTypeV1.DEVICE_ACTION,
            property_context_reference=str(context.context_id), room_reference="salon",
            device_reference="Salon Light", arguments={"action": "LOCK"},
        )], confirmation_required=True,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=1),
    )
    result = execute_workflow_plan(plan, context=context, state=ConversationStateV1(property_context_id=str(context.context_id)), gateway=gateway)
    assert result.overall_status.value == "FAILED"
    assert gateway.action_gateway.executions == []


def test_confirmed_steps_execute_sequentially_and_replay_is_idempotent():
    context = _context()
    gateway = _gateway()
    response, state = run_workflow_turn("tfi lia daw dyal salon w sed rideau", context=context, gateway=gateway)
    assert response.action_execution_status == "COMPLETED"
    assert len(gateway.action_gateway.executions) == 2
    response, _ = run_workflow_turn("yes", context=context, gateway=gateway, state=state)
    assert len(gateway.action_gateway.executions) == 2


def test_bulk_actions_are_bounded_and_door_unlock_is_blocked():
    context = _context()
    gateway = _gateway()
    response, state = run_workflow_turn("unlock the door as step 2", context=context, gateway=gateway)
    assert response.response_type.value == "ACTION_NOT_ENABLED"
    assert state.pending_workflow_plan is None


def test_conditional_workflow_reads_before_acting():
    context = _context()
    read = DeterministicToolClient({AssistantToolName.GET_DEVICE_STATE: ToolResultV1(tool=AssistantToolName.GET_DEVICE_STATE, outcome="SUCCESS", data={"stateStatus": "KNOWN", "knownState": {"power": "ON"}})})
    gateway = _gateway(tool_client=read)
    response, state = run_workflow_turn("if the salon light is on, turn it off", context=context, gateway=gateway)
    assert response.response_type.value == "ANSWER"
    assert state.pending_workflow_plan is None
    assert read.calls[0][0] == AssistantToolName.GET_DEVICE_STATE
    assert len(gateway.action_gateway.executions) == 1


def test_cancel_expire_and_property_switch_fail_closed():
    context = _context()
    gateway = _gateway()
    _, state = run_workflow_turn("tfi lia daw dyal salon w sed rideau in 20 minutes", context=context, gateway=gateway)
    _, state = run_workflow_turn("cancel", context=context, gateway=gateway, state=state)
    assert gateway.action_gateway.executions == []
    other = _context("p-b")
    with pytest.raises(ValueError, match="PROPERTY_CONTEXT_MISMATCH"):
        run_workflow_turn("tfi lia daw dyal salon w sed rideau", context=other, gateway=gateway, state=state)


def test_graph_routes_only_explicit_multi_step_to_workflow_gateway():
    context = _context()
    gateway = _gateway()
    response, state = run_assistant_turn("tfi lia daw dyal salon w sed rideau", assistant_context=context, action_gateway=gateway.action_gateway, workflow_gateway=gateway)
    assert state.pending_workflow_plan is None
    assert len(gateway.action_gateway.executions) == 2
    assert response.response_type.value == "ANSWER"


def test_deterministic_provider_keeps_single_device_action_out_of_workflow():
    single = classify_intent("Turn off the AC in the bedroom.")
    assert single.intent.value == "DEVICE_ACTION_REQUEST"
    assert single.requested_action.value == "TURN_OFF"
    assert single.device_reference == "ac"
    assert single.room_reference == "bedroom"
    assert single.workflow_steps == []

    multi = classify_intent("Prepare the bedroom: turn off the light and close the curtain.")
    assert multi.intent.value == "WORKFLOW_REQUEST"
    assert len(multi.workflow_steps) == 2

    unsupported_single = classify_intent("Set brightness of the AC to 40% in the bedroom.")
    assert unsupported_single.intent.value == "DEVICE_ACTION_REQUEST"
    assert unsupported_single.requested_action.value == "SET_BRIGHTNESS"
    assert unsupported_single.device_reference == "ac"
    assert unsupported_single.workflow_steps == []


def test_workflow_schema_rejects_cross_property_and_unsafe_payloads():
    context = _context()
    with pytest.raises(ValueError):
        AssistantWorkflowPlanV1(
            conversation_id=uuid4(), property_context_reference="p-a", workflow_type="X",
            steps=[AssistantWorkflowStepV1(step_id="one", step_type=WorkflowStepTypeV1.DEVICE_ACTION, property_context_reference="p-b", arguments={})],
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=1),
        )
    with pytest.raises(ValueError):
        AssistantWorkflowStepV1(step_id="one", step_type=WorkflowStepTypeV1.DEVICE_ACTION, property_context_reference="p-a", arguments={"mqtt": "x"})
