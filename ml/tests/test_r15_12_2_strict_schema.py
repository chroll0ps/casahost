from __future__ import annotations

import copy

import pytest
from pydantic import ValidationError

from casahost_ml.generative.providers.schema_compat import (
    audit_strict_schema,
    build_strict_provider_schema,
)
from casahost_ml.generative.schemas import (
    AssistantIntentV1,
    RequestedAction,
)


def _payload() -> dict[str, object]:
    return {
        "intent": "DEVICE_ACTION_REQUEST",
        "language": "ENGLISH",
        "response_language": "ENGLISH",
        "room_reference": None,
        "device_reference": None,
        "recommendation_reference": None,
        "requested_action": None,
        "parameter_value": None,
        "temporal_expression": None,
        "needs_clarification": False,
        "clarification_question": None,
        "confirmation_state": "CONFIRMATION_REQUIRED",
        "execution_allowed": False,
        "safety_reason": "R15.1_FOUNDATION_NON_EXECUTING",
    }


def test_transport_schema_closes_and_requires_every_property() -> None:
    schema = build_strict_provider_schema(AssistantIntentV1)
    assert schema["additionalProperties"] is False
    assert set(schema["required"]) == set(schema["properties"])
    assert schema["properties"]["requested_action"]["type"] == ["string", "null"]
    assert set(schema["properties"]["requested_action"]["enum"]) == {
        *(action.value for action in RequestedAction),
        None,
    }
    assert schema["properties"]["parameter_value"]["type"] == ["number", "string", "null"]
    assert audit_strict_schema(schema) == []


def test_original_pydantic_model_is_not_mutated() -> None:
    original = copy.deepcopy(AssistantIntentV1.model_json_schema())
    build_strict_provider_schema(AssistantIntentV1)
    assert AssistantIntentV1.model_json_schema() == original


@pytest.mark.parametrize("action", list(RequestedAction))
def test_every_requested_action_round_trips_through_original_validator(action: RequestedAction) -> None:
    payload = _payload()
    payload["requested_action"] = action.value
    validated = AssistantIntentV1.model_validate(payload)
    assert validated.requested_action == action


def test_nullable_requested_action_round_trips_as_none() -> None:
    validated = AssistantIntentV1.model_validate(_payload())
    assert validated.requested_action is None


@pytest.mark.parametrize(
    "payload",
    [
        {**_payload(), "requested_action": "NOT_AN_ACTION"},
        {**_payload(), "requested_action": {"kind": "TURN_OFF"}},
        {**_payload(), "unexpected": True},
        {**_payload(), "parameter_value": {"action": "TURN_OFF"}},
        {**_payload(), "requested_action": 42},
    ],
)
def test_invalid_action_payloads_fail_closed(payload: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        AssistantIntentV1.model_validate(payload)


def test_schema_auditor_detects_groq_incompatible_constructs() -> None:
    findings = audit_strict_schema(
        {
            "type": "object",
            "properties": {
                "value": {
                    "anyOf": [{"type": "string"}, {"type": "string"}],
                },
                "open": {"type": "object"},
            },
            "required": ["value"],
        }
    )
    codes = {finding["code"] for finding in findings}
    assert "AMBIGUOUS_ANYOF" in codes
    assert "MISSING_ADDITIONAL_PROPERTIES_FALSE" in codes
    assert "OPTIONAL_PROPERTY_NOT_REQUIRED" in codes


def test_schema_auditor_detects_invalid_discriminator() -> None:
    findings = audit_strict_schema(
        {
            "oneOf": [{"type": "string"}, {"type": "null"}],
            "discriminator": {"propertyName": "kind"},
        }
    )
    assert any(item["code"] == "INVALID_DISCRIMINATOR" for item in findings)
