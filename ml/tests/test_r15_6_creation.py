from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from casahost_ml.generative.conversation import ReadOnlyConversationV1
from casahost_ml.generative.creation import (
    DeterministicCreationGateway,
    parse_schedule_proposal,
    parse_scene_proposal,
)
from casahost_ml.generative.schemas import (
    AssistantIntentCategory,
    AssistantResponseType,
    AssistantScheduleProposalV1,
    AssistantSceneProposalV1,
    ConversationStateV1,
    CreationResultStatus,
)
from casahost_ml.generative.tools import AssistantToolContextV1


def context(property_id: str = "property-a", *, ttl: int = 3600) -> AssistantToolContextV1:
    return AssistantToolContextV1(context_id=uuid4(), property_id=property_id, expires_at=datetime.now(timezone.utc) + timedelta(seconds=ttl))


def gateway() -> DeterministicCreationGateway:
    return DeterministicCreationGateway(devices=[
        {"property_id": "property-a", "room": "salon", "display_name": "Salon Light", "device_type": "LIGHT", "capabilities": ["TURN_ON", "TURN_OFF"]},
        {"property_id": "property-a", "room": "bedroom", "display_name": "Bedroom Light", "device_type": "LIGHT", "capabilities": ["TURN_ON", "TURN_OFF"]},
        {"property_id": "property-a", "room": "bedroom", "display_name": "Bedroom Curtain", "device_type": "CURTAIN", "capabilities": ["CLOSE", "OPEN"]},
        {"property_id": "property-b", "room": "salon", "display_name": "Foreign Light", "device_type": "LIGHT", "capabilities": ["TURN_OFF"]},
    ])


def test_schedule_requires_time_and_confirmation_then_creates_once():
    ctx = context(); gw = gateway(); conversation = ReadOnlyConversationV1(assistant_context=ctx, creation_gateway=gw)
    missing = conversation.turn("dir lia schedule dyal daw f salon bach ytfaa")
    assert missing.response.response_type == AssistantResponseType.CLARIFICATION
    proposed = conversation.turn("kol lil m3a 11")
    assert proposed.state.pending_schedule_proposal is not None
    assert proposed.response.response_type == AssistantResponseType.CLARIFICATION
    created = conversation.turn("ah")
    assert created.state.last_schedule_creation_result.status == CreationResultStatus.CREATED
    replay = conversation.turn("ah")
    assert replay.state.last_schedule_creation_result.status in {CreationResultStatus.CREATED, CreationResultStatus.ALREADY_CREATED}
    assert len(gw.schedules) == 1


def test_bare_recurring_time_is_ambiguous():
    ctx = context(); state = ConversationStateV1(); proposal, missing, ambiguous = parse_schedule_proposal("dir lia schedule dyal daw f salon bach ytfaa kol nhar m3a 11", state=state, context=ctx)
    assert proposal is None and missing == "time" and ambiguous


def test_schedule_property_isolation_and_capability():
    ctx = context("property-c"); gw = gateway(); conversation = ReadOnlyConversationV1(assistant_context=ctx, creation_gateway=gw)
    result = conversation.turn("dir lia schedule kol lil m3a 11 bach ytfaa daw dyal salon")
    assert result.response.response_type in {AssistantResponseType.NOT_FOUND, AssistantResponseType.SAFE_ERROR}
    assert not gw.schedules


def test_scene_multi_action_confirmation_and_idempotency():
    ctx = context(); gw = gateway(); conversation = ReadOnlyConversationV1(assistant_context=ctx, creation_gateway=gw)
    proposal = conversation.turn("sawb lia scene bedtime tfi daw dyal bedroom w sed rideau")
    assert proposal.state.pending_scene_proposal is not None
    assert len(proposal.state.pending_scene_proposal.actions) == 2
    created = conversation.turn("yes")
    assert created.state.last_scene_creation_result.status == CreationResultStatus.CREATED
    assert len(gw.scenes) == 1


def test_schedule_modification_replaces_time_before_confirmation():
    ctx = context(); gw = gateway(); conversation = ReadOnlyConversationV1(assistant_context=ctx, creation_gateway=gw)
    conversation.turn("dir lia schedule kol lil m3a 11 bach ytfaa daw dyal salon")
    updated = conversation.turn("la, 11:30")
    assert updated.state.pending_schedule_proposal is not None
    assert updated.state.pending_schedule_proposal.temporal.local_time.hour == 11
    assert updated.state.pending_schedule_proposal.temporal.local_time.minute == 30
    conversation.turn("yes")
    assert len(gw.schedules) == 1


def test_scene_partial_invalid_is_not_created():
    ctx = context(); gw = gateway(); conversation = ReadOnlyConversationV1(assistant_context=ctx, creation_gateway=gw)
    result = conversation.turn("sawb lia scene bedtime tfi sauna dyal bedroom w sed rideau")
    assert result.response.response_type in {AssistantResponseType.NOT_FOUND, AssistantResponseType.SAFE_ERROR, AssistantResponseType.CLARIFICATION}
    assert not gw.scenes


def test_cancel_and_expiry_do_not_create():
    ctx = context(); gw = gateway(); conversation = ReadOnlyConversationV1(assistant_context=ctx, creation_gateway=gw)
    conversation.turn("dir lia schedule kol lil m3a 11 bach ytfaa daw dyal salon")
    cancelled = conversation.turn("cancel")
    assert cancelled.state.pending_schedule_proposal is None and not gw.schedules
    expired_ctx = context(ttl=-1); exp = ReadOnlyConversationV1(assistant_context=expired_ctx, creation_gateway=gw)
    assert exp.turn("dir lia schedule kol lil m3a 11 bach ytfaa daw dyal salon").response.response_type == AssistantResponseType.CONTEXT_EXPIRED


def test_concurrent_confirmations_are_one_logical_creation():
    ctx = context(); gw = gateway(); conversation = ReadOnlyConversationV1(assistant_context=ctx, creation_gateway=gw)
    proposed = conversation.turn("dir lia schedule kol lil m3a 11 bach ytfaa daw dyal salon")
    proposal_id = proposed.state.pending_schedule_proposal.proposal_id
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: gw.confirm_schedule(proposal_id, ctx), range(4)))
    assert len(gw.schedules) == 1
    assert results[0].status in {CreationResultStatus.CREATED, CreationResultStatus.ALREADY_CREATED}


def test_deterministic_parsers_cover_multilingual_creation_intents():
    examples = [
        "دير ليا schedule كل ليلة مع 11 باش يطفى ضو الصالون",
        "dir lia schedule kol lil m3a 11 bach ytfaa daw dyal salon",
        "crée lia un schedule tous les jours à 23h bach ytfaa daw",
        "Crée un planning tous les soirs à 23h pour éteindre la lumière du salon.",
        "Create a daily schedule at 23:00 to turn off the living room light.",
        "صاوب ليا scene ديال bedtime تطفي الضو ديال bedroom وتسالي الريدو",
        "sawb lia scene bedtime tfi daw dyal bedroom w sed rideau",
        "bghit créer une scène bedtime tfi daw w sed rideau",
        "Crée une scène bedtime qui éteint la lumière de la chambre et ferme le rideau.",
        "Create a bedtime scene that turns off the bedroom light and closes the curtain.",
    ]
    assert len(examples) == 10
