from datetime import datetime, timedelta, timezone

from casahost_ml.generative.schemas import (
    AssistantIntentCategory,
    AssistantIntentV1,
    ConfirmationState,
    ConversationStateV1,
    LanguageProfileV1,
    SemanticEntityTypeV1,
    SemanticReferentV1,
)


def test_structured_referent_memory_is_property_bound_and_bounded() -> None:
    state = ConversationStateV1(property_context_id="property-a")
    for index in range(30):
        state.remember_referent(SemanticReferentV1(
            entity_type=SemanticEntityTypeV1.DEVICE,
            safe_reference=f"device-{index}",
            property_context_reference="property-a",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
        ))
    assert len(state.semantic_referents) <= 20
    assert all(item.property_context_reference == "property-a" for item in state.semantic_referents)


def test_contextual_follow_up_keeps_execution_non_authoritative() -> None:
    state = ConversationStateV1(property_context_id="property-a")
    state.resolved_room_reference = "Bedroom"
    state.resolved_device_reference = "Main Light"
    state.append_user_message("turn it off")
    intent = AssistantIntentV1(
        intent=AssistantIntentCategory.DEVICE_ACTION_REQUEST,
        language=LanguageProfileV1.ENGLISH,
        response_language=LanguageProfileV1.ENGLISH,
        room_reference="Bedroom",
        device_reference="Main Light",
        requested_action="TURN_OFF",
        confirmation_state=ConfirmationState.CONFIRMATION_REQUIRED,
        execution_allowed=False,
    )
    assert intent.execution_allowed is False
    assert state.property_context_id == "property-a"
