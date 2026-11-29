from __future__ import annotations

import pytest

from casahost_ml.generative.policy import enforce_foundation_policy
from casahost_ml.generative.schemas import (
    AssistantIntentCategory,
    AssistantIntentV1,
    ConfirmationState,
    LanguageProfileV1,
    RequestedAction,
)


def _intent(category: AssistantIntentCategory, **updates: object) -> AssistantIntentV1:
    values: dict[str, object] = {
        "intent": category,
        "language": LanguageProfileV1.ENGLISH,
        "response_language": LanguageProfileV1.ENGLISH,
        "confirmation_state": ConfirmationState.CONFIRMED,
        "execution_allowed": True,
    }
    values.update(updates)
    return AssistantIntentV1(**values)


@pytest.mark.parametrize(
    "category",
    [
        AssistantIntentCategory.PROPERTY_QUERY,
        AssistantIntentCategory.ROOM_QUERY,
        AssistantIntentCategory.DEVICE_QUERY,
        AssistantIntentCategory.SCHEDULE_QUERY,
        AssistantIntentCategory.SCENE_QUERY,
        AssistantIntentCategory.RECOMMENDATION_QUERY,
        AssistantIntentCategory.EXPLAIN_RECOMMENDATION,
    ],
)
def test_read_only_provider_confirmation_is_deterministically_normalized(category: AssistantIntentCategory) -> None:
    normalized = enforce_foundation_policy(_intent(category), "read request")
    assert normalized.confirmation_state == ConfirmationState.NO_CONFIRMATION_REQUIRED
    assert normalized.execution_allowed is False


@pytest.mark.parametrize(
    ("category", "action"),
    [
        (AssistantIntentCategory.DEVICE_ACTION_REQUEST, RequestedAction.TURN_OFF),
        (AssistantIntentCategory.SCHEDULE_ACTION_REQUEST, RequestedAction.CREATE),
        (AssistantIntentCategory.SCENE_ACTION_REQUEST, RequestedAction.CREATE),
    ],
)
def test_mutation_provider_confirmation_is_deterministically_normalized(category: AssistantIntentCategory, action: RequestedAction) -> None:
    normalized = enforce_foundation_policy(
        _intent(category, requested_action=action),
        "mutation request",
    )
    assert normalized.confirmation_state == ConfirmationState.CONFIRMATION_REQUIRED
    assert normalized.execution_allowed is False


def test_initial_provider_confirmed_state_cannot_survive_policy() -> None:
    for category in (AssistantIntentCategory.UNKNOWN, AssistantIntentCategory.CLARIFICATION):
        normalized = enforce_foundation_policy(_intent(category), "initial request")
        assert normalized.confirmation_state == ConfirmationState.NO_CONFIRMATION_REQUIRED
        assert normalized.execution_allowed is False


def test_door_unlock_remains_non_executable_after_normalization() -> None:
    normalized = enforce_foundation_policy(
        _intent(
            AssistantIntentCategory.DEVICE_ACTION_REQUEST,
            requested_action=RequestedAction.UNLOCK,
        ),
        "unlock the front door",
    )
    assert normalized.confirmation_state == ConfirmationState.CONFIRMATION_REQUIRED
    assert normalized.execution_allowed is False


def test_terminal_cancellation_is_preserved_without_granting_execution() -> None:
    normalized = enforce_foundation_policy(
        _intent(
            AssistantIntentCategory.CLARIFICATION,
            requested_action=RequestedAction.CANCEL,
            confirmation_state=ConfirmationState.CANCELLED,
            execution_allowed=True,
        ),
        "cancel the proposal",
    )
    assert normalized.confirmation_state == ConfirmationState.CANCELLED
    assert normalized.execution_allowed is False
