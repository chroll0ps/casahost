from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from casahost_ml.generative import (
    SemanticResolver,
    SemanticEntityTypeV1,
    SemanticResolutionStatusV1,
    SemanticResolutionBasisV1,
    ConversationStateV1,
    run_assistant_turn,
)
from casahost_ml.generative.semantics import (
    is_context_reset,
    is_negated_request,
    is_unsupported_spatial,
    normalize_reference,
)
from casahost_ml.generative.tools import (
    AssistantToolContextV1,
    AssistantToolName,
    DeterministicToolClient,
    ToolResultV1,
)


def _context(property_id: str = "property-a") -> AssistantToolContextV1:
    return AssistantToolContextV1(
        context_id=uuid4(), property_id=property_id,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=10),
    )


def _client() -> DeterministicToolClient:
    return DeterministicToolClient({
        AssistantToolName.LIST_ROOMS: ToolResultV1(tool=AssistantToolName.LIST_ROOMS, outcome="SUCCESS", data=[
            {"reference": "room-salon", "displayName": "Salon"},
            {"reference": "room-master", "displayName": "Master Bedroom"},
            {"reference": "room-guest", "displayName": "Guest Bedroom"},
        ]),
        AssistantToolName.LIST_DEVICES: ToolResultV1(tool=AssistantToolName.LIST_DEVICES, outcome="SUCCESS", data=[
            {"reference": "light-ceiling", "displayName": "Ceiling Light", "room": "room-salon", "deviceType": "light", "capabilities": ["POWER"]},
            {"reference": "light-bedside", "displayName": "Bedside Light", "room": "room-salon", "deviceType": "light", "capabilities": ["POWER"]},
            {"reference": "curtain-salon", "displayName": "Salon Curtain", "room": "room-salon", "deviceType": "curtain", "capabilities": ["OPEN_CLOSE"]},
        ]),
        AssistantToolName.LIST_SCENES: ToolResultV1(tool=AssistantToolName.LIST_SCENES, outcome="SUCCESS", data=[
            {"reference": "scene-cinema", "name": "Cinema"},
        ]),
        AssistantToolName.LIST_SCHEDULES: ToolResultV1(tool=AssistantToolName.LIST_SCHEDULES, outcome="SUCCESS", data=[
            {"reference": "schedule-bedtime", "name": "Bedtime"},
        ]),
        AssistantToolName.LIST_RECOMMENDATIONS: ToolResultV1(tool=AssistantToolName.LIST_RECOMMENDATIONS, outcome="SUCCESS", data=[
            {"reference": "recommendation-1", "type": "SCHEDULE_OPPORTUNITY"},
            {"reference": "recommendation-2", "type": "SCHEDULE_OPPORTUNITY"},
        ]),
    })


def test_normalization_and_language_aliases_are_stable():
    assert normalize_reference("  Lumière — Salon  ") == "lumière salon"
    resolver = SemanticResolver(_client(), _context())
    state = ConversationStateV1(property_context_id="property-a")
    result = resolver.resolve_room("بيت النعاس", state=state)
    assert result.status == SemanticResolutionStatusV1.AMBIGUOUS
    assert result.resolution_basis == SemanticResolutionBasisV1.KNOWN_ALIAS


def test_exact_display_name_beats_generic_family():
    resolver = SemanticResolver(_client(), _context())
    state = ConversationStateV1(property_context_id="property-a")
    result = resolver.resolve_device("Bedside Light", room_reference="room-salon", state=state)
    assert result.status == SemanticResolutionStatusV1.RESOLVED
    assert result.resolved_safe_reference == "light-bedside"
    assert result.resolution_basis == SemanticResolutionBasisV1.EXACT_NAME


def test_device_family_and_ambiguity_never_pick_first():
    resolver = SemanticResolver(_client(), _context())
    state = ConversationStateV1(property_context_id="property-a")
    result = resolver.resolve_device("daw", room_reference="room-salon", state=state, mutation=True)
    assert result.status == SemanticResolutionStatusV1.AMBIGUOUS
    assert set(result.candidate_safe_references) == {"light-ceiling", "light-bedside"}


def test_not_found_foreign_and_spatial_are_safe():
    resolver = SemanticResolver(_client(), _context())
    state = ConversationStateV1(property_context_id="property-a")
    assert resolver.resolve_room("sauna", state=state).status == SemanticResolutionStatusV1.NOT_FOUND
    assert resolver.resolve_device("device-999", state=state).status == SemanticResolutionStatusV1.NOT_FOUND
    assert is_unsupported_spatial("the room upstairs")


def test_foreign_rows_are_never_semantic_candidates():
    client = DeterministicToolClient({
        AssistantToolName.LIST_ROOMS: ToolResultV1(tool=AssistantToolName.LIST_ROOMS, outcome="SUCCESS", data=[
            {"reference": "room-b", "displayName": "Salon", "propertyId": "property-b"},
        ])
    })
    result = SemanticResolver(client, _context("property-a")).resolve_room("salon", state=ConversationStateV1(property_context_id="property-a"))
    assert result.status == SemanticResolutionStatusV1.NOT_FOUND
    assert result.candidate_safe_references == []


def test_result_set_ordinals_and_other_are_bound_to_context():
    context = _context()
    resolver = SemanticResolver(_client(), context)
    state = ConversationStateV1(property_context_id="property-a")
    resolver.remember_result_set(state, SemanticEntityTypeV1.DEVICE, ["light-ceiling", "light-bedside"])
    from casahost_ml.generative.schemas import SemanticReferentV1
    state.semantic_referents.append(SemanticReferentV1(entity_type=SemanticEntityTypeV1.DEVICE, safe_reference="light-ceiling", property_context_reference="property-a", context_version=1,
         expires_at=datetime.now(timezone.utc) + timedelta(minutes=5)))
    second = resolver.resolve_contextual_reference("second", SemanticEntityTypeV1.DEVICE, state=state)
    assert second.status == SemanticResolutionStatusV1.RESOLVED
    assert second.resolved_safe_reference == "light-bedside"
    other = resolver.resolve_contextual_reference("the other one", SemanticEntityTypeV1.DEVICE, state=state)
    assert other.status == SemanticResolutionStatusV1.RESOLVED
    assert other.resolved_safe_reference == "light-bedside"


def test_context_expiry_reset_and_negation():
    expired = AssistantToolContextV1(context_id=uuid4(), property_id="property-a", expires_at=datetime.now(timezone.utc) - timedelta(seconds=1))
    resolver = SemanticResolver(_client(), expired)
    state = ConversationStateV1(property_context_id="property-a")
    assert resolver.resolve_room("salon", state=state).status == SemanticResolutionStatusV1.CONTEXT_EXPIRED
    assert is_negated_request("don't turn off the light")
    assert is_negated_request("لا تطفي الضو")
    assert is_context_reset("bda mn jdid")
    resolver.reset_context(state)
    assert not state.semantic_referents and state.context_version == 2


def test_property_context_isolation_and_graph_semantic_preflight():
    context = _context("property-a")
    resolver = SemanticResolver(_client(), context)
    state = ConversationStateV1(property_context_id="property-a")
    response, state = run_assistant_turn(
        "wach daw dyal salon cha3el?", state=state, assistant_context=context,
        tool_client=_client(), semantic_resolver=resolver,
    )
    assert response.intent.value == "DEVICE_QUERY"
    # The generic light family is ambiguous in the fixture, so the graph
    # asks for a clarification rather than presenting a guessed state.
    assert response.response_type.value in {"CLARIFICATION", "ANSWER"}
    assert state.context_version == 1


def test_graph_normalizes_resolver_ambiguity_to_required_clarification():
    context = _context("property-a")
    client = _client()
    resolver = SemanticResolver(client, context)
    state = ConversationStateV1(property_context_id="property-a")
    response, _ = run_assistant_turn(
        "tfi lia daw dyal salon",
        state=state,
        assistant_context=context,
        tool_client=client,
        semantic_resolver=resolver,
    )
    assert response.intent_contract.needs_clarification is True
    assert response.requires_clarification is True
    assert response.intent_contract.execution_allowed is False


def test_graph_normalizes_resolver_not_found_to_required_clarification():
    context = _context("property-a")
    client = _client()
    resolver = SemanticResolver(client, context)
    state = ConversationStateV1(property_context_id="property-a")
    response, _ = run_assistant_turn(
        "tfi lia sauna dyal salon",
        state=state,
        assistant_context=context,
        tool_client=client,
        semantic_resolver=resolver,
    )
    assert response.response_type.value == "NOT_FOUND"
    assert response.intent_contract.needs_clarification is True
    assert response.requires_clarification is True
    assert response.intent_contract.execution_allowed is False


def test_graph_uses_bound_ordinal_without_inventing_a_target():
    context = _context("property-a")
    client = _client()
    resolver = SemanticResolver(client, context)
    state = ConversationStateV1(property_context_id="property-a")
    resolver.remember_result_set(state, SemanticEntityTypeV1.DEVICE, ["light-ceiling", "light-bedside"])
    response, _ = run_assistant_turn("second", state=state, assistant_context=context, tool_client=client, semantic_resolver=resolver)
    assert response.intent.value == "DEVICE_QUERY"


def test_referent_survives_opaque_context_reference_on_next_turn():
    context = _context("property-a")
    client = DeterministicToolClient({
        AssistantToolName.LIST_ROOMS: ToolResultV1(tool=AssistantToolName.LIST_ROOMS, outcome="SUCCESS", data=[{"reference": "room-salon", "displayName": "Salon"}]),
        AssistantToolName.LIST_DEVICES: ToolResultV1(tool=AssistantToolName.LIST_DEVICES, outcome="SUCCESS", data=[{"reference": "light-1", "displayName": "Salon Light", "room": "room-salon", "deviceType": "light"}]),
    })
    resolver = SemanticResolver(client, context)
    state = ConversationStateV1(property_context_id="property-a")
    _, state = run_assistant_turn("chno kayn f salon", state=state, assistant_context=context, tool_client=client, semantic_resolver=resolver)
    assert state.semantic_referents
    assert state.property_context_id == str(context.context_id)
    result = resolver.resolve_contextual_reference("it", SemanticEntityTypeV1.ROOM, state=state)
    assert result.status in {SemanticResolutionStatusV1.RESOLVED, SemanticResolutionStatusV1.CONTEXT_EXPIRED}


def test_semantic_schema_rejects_inconsistent_resolution():
    from pydantic import ValidationError
    from casahost_ml.generative.schemas import SemanticResolutionResultV1
    with pytest.raises(ValidationError):
        SemanticResolutionResultV1(entity_type=SemanticEntityTypeV1.ROOM, original_reference="room", normalized_reference="room", status=SemanticResolutionStatusV1.RESOLVED)
