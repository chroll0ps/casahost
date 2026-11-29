from datetime import datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from pydantic import SecretStr

from casahost_ml.generative.actions import (
    DeterministicActionGateway,
    DeviceActionPolicy,
    SpringDeviceActionGateway,
    run_device_action_turn,
)
from casahost_ml.generative.graph import run_assistant_turn
from casahost_ml.generative.intent import classify_intent
from casahost_ml.generative.schemas import (
    AssistantIntentCategory,
    AssistantResponseType,
    DeviceActionPolicyDecision,
    DeviceActionResultStatus,
    LanguageProfileV1,
    RequestedAction,
)
from casahost_ml.generative.tools import AssistantToolContextV1


def context(property_id: str = "property-a", *, seconds: int = 300) -> AssistantToolContextV1:
    return AssistantToolContextV1(
        context_id=uuid4(),
        property_id=property_id,
        expires_at=datetime.now(timezone.utc) + timedelta(seconds=seconds),
    )


def devices() -> list[dict]:
    return [
        {
            "property_id": "property-a",
            "room": "Salon",
            "display_name": "Salon Light",
            "device_type": "LIGHT",
            "capabilities": ["TURN_ON", "TURN_OFF", "SET_BRIGHTNESS"],
            "state": "OFF",
        },
        {
            "property_id": "property-a",
            "room": "Bedroom",
            "display_name": "Bedroom AC",
            "device_type": "AIR_CONDITIONER",
            "capabilities": ["TURN_ON", "TURN_OFF", "SET_TEMPERATURE"],
            "state": "UNKNOWN",
        },
        {
            "property_id": "property-a",
            "room": "Salon",
            "display_name": "Salon Curtain",
            "device_type": "CURTAIN",
            "capabilities": ["SET_POSITION", "OPEN", "CLOSE"],
            "state": "UNKNOWN",
        },
    ]


def propose(gateway: DeterministicActionGateway, ctx: AssistantToolContextV1, text: str):
    # Delayed actions are intentionally confirmation-gated under v3; the
    # ordinary single-device environmental actions execute directly.
    response, state = run_device_action_turn(f"{text} in 20 minutes", context=ctx, gateway=gateway)
    assert response.response_type == AssistantResponseType.CLARIFICATION
    assert response.device_action_proposal is not None
    assert len(gateway.executions) == 0
    return response, state


def test_proposal_requires_confirmation_and_executes_once() -> None:
    gateway = DeterministicActionGateway(devices())
    ctx = context()
    response, state = propose(gateway, ctx, "tfi lia daw dyal salon")

    confirmed, state = run_device_action_turn("wakha", context=ctx, gateway=gateway, state=state)
    assert confirmed.device_action_result is not None
    assert confirmed.device_action_result.result_status == DeviceActionResultStatus.ALREADY_SATISFIED
    assert len(gateway.executions) == 1

    replay, _ = run_device_action_turn("wakha", context=ctx, gateway=gateway, state=state)
    assert replay.device_action_result is not None
    assert replay.device_action_result.result_status == DeviceActionResultStatus.ALREADY_EXECUTED
    assert len(gateway.executions) == 1


def test_cancel_does_not_execute() -> None:
    gateway = DeterministicActionGateway(devices())
    ctx = context()
    _, state = propose(gateway, ctx, "turn off the salon light")
    cancelled, state = run_device_action_turn("no", context=ctx, gateway=gateway, state=state)
    assert cancelled.response_text
    assert state.pending_device_action is None
    assert len(gateway.executions) == 0


def test_modification_replaces_pending_proposal_without_execution() -> None:
    gateway = DeterministicActionGateway(devices())
    ctx = context()
    first, state = propose(gateway, ctx, "sed lia rideau dyal salon 50%")
    old_id = first.device_action_proposal.proposal_id
    changed, state = run_device_action_turn("change it to 30% in 20 minutes", context=ctx, gateway=gateway, state=state)
    assert changed.device_action_proposal is not None
    assert changed.device_action_proposal.proposal_id != old_id
    assert changed.device_action_proposal.normalized_value == 30
    assert len(gateway.executions) == 0


def test_expired_pending_proposal_is_blocked_without_execution() -> None:
    gateway = DeterministicActionGateway(devices())
    ctx = context()
    _, state = propose(gateway, ctx, "tfi lia daw dyal salon")
    assert state.pending_device_action is not None
    state.pending_device_action.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    expired, state = run_device_action_turn("wakha", context=ctx, gateway=gateway, state=state)
    assert expired.response_type == AssistantResponseType.CONTEXT_EXPIRED
    assert len(gateway.executions) == 0


def test_ambiguous_and_missing_devices_fail_closed() -> None:
    ambiguous = DeterministicActionGateway(devices() + [{**devices()[0], "display_name": "Salon Bedside Light"}])
    response, _ = run_device_action_turn("tfi lia daw dyal salon", context=context(), gateway=ambiguous)
    assert response.response_type == AssistantResponseType.CLARIFICATION
    assert response.clarification_options
    assert not ambiguous.executions

    missing, _ = run_device_action_turn("tfi lia sauna dyal salon", context=context(), gateway=DeterministicActionGateway(devices()))
    assert missing.response_type == AssistantResponseType.NOT_FOUND


def test_cross_property_and_unsafe_bulk_unlock_are_blocked() -> None:
    gateway = DeterministicActionGateway(devices())
    foreign, _ = run_device_action_turn("tfi lia daw dyal salon", context=context("property-b"), gateway=gateway)
    assert foreign.response_type in {AssistantResponseType.NOT_FOUND, AssistantResponseType.SAFE_ERROR}
    assert not gateway.executions

    unlock, _ = run_device_action_turn("unlock door dyal salon", context=context(), gateway=gateway)
    assert unlock.response_type == AssistantResponseType.ACTION_NOT_ENABLED
    assert not gateway.executions

    bulk, _ = run_device_action_turn("turn off all lights", context=context(), gateway=gateway)
    assert bulk.response_type in {AssistantResponseType.ACTION_NOT_ENABLED, AssistantResponseType.CLARIFICATION}
    delayed, _ = run_device_action_turn("turn off the salon light in 20 minutes", context=context(), gateway=gateway)
    assert delayed.response_type in {AssistantResponseType.ACTION_NOT_ENABLED, AssistantResponseType.CLARIFICATION}
    assert not gateway.executions


def test_controller_offline_and_unknown_state_are_truthful() -> None:
    offline_devices = [{**devices()[0], "controller_online": False}]
    gateway = DeterministicActionGateway(offline_devices)
    ctx = context()
    _, state = propose(gateway, ctx, "tfi lia daw dyal salon")
    result, _ = run_device_action_turn("yes", context=ctx, gateway=gateway, state=state)
    assert result.device_action_result is not None
    assert result.device_action_result.result_status == DeviceActionResultStatus.CONTROLLER_OFFLINE

    gateway = DeterministicActionGateway(devices())
    ctx = context()
    _, state = propose(gateway, ctx, "turn on the bedroom AC")
    confirmed, _ = run_device_action_turn("yes", context=ctx, gateway=gateway, state=state)
    assert confirmed.device_action_result is not None
    assert confirmed.device_action_result.result_status == DeviceActionResultStatus.COMMAND_ACCEPTED


@pytest.mark.parametrize(
    ("text", "language", "action"),
    [
        ("طفي ليا الضو ديال الصالون", LanguageProfileV1.DARIJA_ARABIC, RequestedAction.TURN_OFF),
        ("tfi lia daw dyal salon", LanguageProfileV1.DARIJA_LATIN, RequestedAction.TURN_OFF),
        ("tfi lia la lumière dyal salon", LanguageProfileV1.DARIJA_MIXED_FRENCH, RequestedAction.TURN_OFF),
        ("Éteins la lumière du salon", LanguageProfileV1.FRENCH, RequestedAction.TURN_OFF),
        ("Turn off the salon light", LanguageProfileV1.ENGLISH, RequestedAction.TURN_OFF),
        ("sed lia rideau dyal salon 50%", LanguageProfileV1.DARIJA_LATIN, RequestedAction.SET_POSITION),
    ],
)
def test_multilingual_action_intent_contract(text: str, language: LanguageProfileV1, action: RequestedAction) -> None:
    parsed = classify_intent(text)
    assert parsed.intent == AssistantIntentCategory.DEVICE_ACTION_REQUEST
    assert parsed.language == language
    assert parsed.requested_action == action
    assert parsed.execution_allowed is False


def test_parameter_bounds_and_policy_are_explicit() -> None:
    parsed = classify_intent("set brightness of salon light to 120%")
    assert parsed.requested_action == RequestedAction.SET_BRIGHTNESS
    gateway = DeterministicActionGateway(devices())
    response, _ = run_device_action_turn("set brightness of salon light to 120%", context=context(), gateway=gateway)
    assert response.response_type == AssistantResponseType.CLARIFICATION
    assert not gateway.proposals
    assert DeviceActionPolicy.decision(RequestedAction.TURN_OFF) == DeviceActionPolicyDecision.NO_CONFIRMATION_REQUIRED
    assert DeviceActionPolicy.decision(RequestedAction.TURN_OFF, delayed=True) == DeviceActionPolicyDecision.CONFIRMATION_REQUIRED
    assert DeviceActionPolicy.decision(RequestedAction.UNLOCK) == DeviceActionPolicyDecision.BLOCKED


def test_graph_and_conversation_action_gateway_opt_in() -> None:
    gateway = DeterministicActionGateway(devices())
    ctx = context()
    response, state = run_assistant_turn(
        "tfi lia daw dyal salon",
        assistant_context=ctx,
        action_gateway=gateway,
    )
    assert response.device_action_result is not None
    assert response.response_type == AssistantResponseType.ANSWER
    assert len(gateway.executions) == 1

    read_only, _ = run_assistant_turn(
        "chno 3ndi mn les schedules?",
        assistant_context=ctx,
        action_gateway=gateway,
    )
    assert read_only.intent == AssistantIntentCategory.SCHEDULE_QUERY
    assert read_only.response_type != AssistantResponseType.ACTION_NOT_ENABLED


def test_context_switch_invalidates_pending_proposal() -> None:
    gateway = DeterministicActionGateway(devices())
    first = context("property-a")
    _, state = propose(gateway, first, "turn on the salon light")
    with pytest.raises(ValueError, match="PROPERTY_CONTEXT_MISMATCH"):
        run_device_action_turn("yes", context=context("property-b"), gateway=gateway, state=state)
    assert not gateway.executions


def test_concurrent_confirmation_has_one_authoritative_execution() -> None:
    gateway = DeterministicActionGateway(devices())
    ctx = context()
    _, state = propose(gateway, ctx, "turn on the salon light")
    proposal_id = state.pending_device_action.proposal_id

    def confirm_once():
        return gateway.confirm(proposal_id, ctx).result_status

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = list(pool.map(lambda _: confirm_once(), range(2)))
    assert len(gateway.executions) == 1
    assert set(statuses) == {DeviceActionResultStatus.COMMAND_ACCEPTED, DeviceActionResultStatus.ALREADY_EXECUTED}


def test_spring_gateway_uses_typed_internal_routes_without_secret_leak() -> None:
    class Response:
        status_code = 200

        def __init__(self, body):
            self.body = body

        def json(self):
            return self.body

        def raise_for_status(self):
            return None

    class Client:
        def __init__(self):
            self.calls = []

        def post(self, url, **kwargs):
            self.calls.append((url, kwargs))
            if url.endswith("/proposals"):
                return Response({"outcome": "PROPOSED", "proposal": {
                    "proposal_id": str(uuid4()), "conversation_id": str(uuid4()),
                    "property_context_id": "ctx", "resolved_room": "Salon",
                    "resolved_device": "Salon Light", "capability": "TURN_OFF",
                    "normalized_action": "TURN_OFF", "confirmation_required": "CONFIRMATION_REQUIRED",
                    "expires_at": (datetime.now(timezone.utc) + timedelta(minutes=1)).isoformat(),
                }})
            return Response({
                "proposal_id": str(uuid4()), "result_status": "COMMAND_ACCEPTED",
                "device_reference": "Salon Light", "action": "TURN_OFF",
            })

    client = Client()
    secret = "unit-test-secret"
    gateway = SpringDeviceActionGateway("http://spring.test", SecretStr(secret), http_client=client)
    ctx = context()
    from casahost_ml.generative.schemas import AssistantDeviceActionProposalV1
    proposal = AssistantDeviceActionProposalV1(
        conversation_id=uuid4(), property_context_id=str(ctx.context_id), resolved_room="Salon",
        resolved_device="Salon Light", capability="TURN_OFF", normalized_action=RequestedAction.TURN_OFF,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=1),
    )
    outcome = gateway.propose(proposal, ctx)
    assert outcome.outcome == "PROPOSED"
    assert client.calls[0][0].endswith("/internal/ai/v1/actions/proposals")
    assert secret not in repr(gateway)
    assert secret not in str(outcome)
    assert client.calls[0][1]["headers"]["Authorization"].endswith(secret)
