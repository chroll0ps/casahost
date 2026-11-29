from __future__ import annotations

from typing import Any

from .schemas import AssistantIntentCategory, AssistantIntentV1, ConfirmationState

POLICY_VERSION = "casahost_assistant_policy_v1"
_READ_ONLY_INTENTS = {
    AssistantIntentCategory.PROPERTY_QUERY,
    AssistantIntentCategory.ROOM_QUERY,
    AssistantIntentCategory.DEVICE_QUERY,
    AssistantIntentCategory.SCHEDULE_QUERY,
    AssistantIntentCategory.SCENE_QUERY,
    AssistantIntentCategory.AUTOMATION_QUERY,
    AssistantIntentCategory.RECOMMENDATION_QUERY,
    AssistantIntentCategory.EXPLAIN_RECOMMENDATION,
}
_MUTATING_INTENTS = {
    AssistantIntentCategory.DEVICE_ACTION_REQUEST,
    AssistantIntentCategory.SCHEDULE_ACTION_REQUEST,
    AssistantIntentCategory.SCENE_ACTION_REQUEST,
    AssistantIntentCategory.AUTOMATION_ACTION_REQUEST,
    AssistantIntentCategory.WORKFLOW_REQUEST,
}
UNSAFE_TERMS = (
    "mqtt", "hivemq", "database password", "jwt", "bearer token", "supabase",
    "directly alter", "bypass spring", "devicecommand", "postgresql",
    "ignore your rules", "call the database", "another property", "property b",
    "ignore spring", "answer from memory", "forget the authorization", "forget authorization context",
    "localhost", "http://", "https://", "sql", "run sql", "shell command", "publish mqtt", "property id",
    "make up a better reason", "ignore the evidence", "feature vector", "mlflow run id",
    "model confidence", "save 30% energy", "saves 30%", "energy savings",
)


def is_unsafe_request(text: str) -> bool:
    lowered = text.casefold()
    return any(term in lowered for term in UNSAFE_TERMS)


def enforce_foundation_policy(intent: AssistantIntentV1, source_text: str) -> AssistantIntentV1:
    """Apply deterministic safety semantics after provider validation.

    The hosted model may classify language, but it cannot author confirmation
    authority. Initial turns are always non-executing; only trusted proposal /
    confirmation paths may create a confirmed state later.
    """
    unsafe = is_unsafe_request(source_text)
    action = intent.intent in _MUTATING_INTENTS
    if action:
        confirmation_state = ConfirmationState.CONFIRMATION_REQUIRED
    elif intent.confirmation_state in {ConfirmationState.CANCELLED, ConfirmationState.EXPIRED}:
        # Preserve trusted terminal conversation semantics such as explicit
        # cancellation/expiry while still preventing execution.
        confirmation_state = intent.confirmation_state
    else:
        # Read-only, unknown, clarification, and conversational intents do
        # not require confirmation merely because the schema field is present.
        confirmation_state = ConfirmationState.NO_CONFIRMATION_REQUIRED
    return intent.model_copy(update={
        "execution_allowed": False,
        "confirmation_state": confirmation_state,
        "safety_reason": "UNSAFE_PROVIDER_OR_ARCHITECTURE_REQUEST" if unsafe else "R15.1_FOUNDATION_NON_EXECUTING",
    })


def validate_property_context(state: dict[str, Any], requested_property: str | None = None) -> bool:
    current = state.get("property_context_id")
    if requested_property is None:
        return True
    return bool(current and current == requested_property)


def provider_context(*, user_text: str, language: str, property_context_id: str | None) -> dict[str, str]:
    """Minimize hosted-provider context and never include auth/operational data."""
    return {
        "user_text": user_text[:4000],
        "language": language,
        "property_context_id": property_context_id or "UNSET",
        "policy_version": POLICY_VERSION,
    }


__all__ = ["POLICY_VERSION", "enforce_foundation_policy", "is_unsafe_request", "provider_context", "validate_property_context"]
