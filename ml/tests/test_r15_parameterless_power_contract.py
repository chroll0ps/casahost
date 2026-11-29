from __future__ import annotations

import json

import pytest
from pydantic import SecretStr, ValidationError

from casahost_ml.generative.config import GenerativeConfig
from casahost_ml.generative.providers.hosted import HostedOpenAICompatibleProvider
from casahost_ml.generative.providers.schema_compat import audit_strict_schema, build_strict_provider_schema
from casahost_ml.generative.schemas import (
    AssistantIntentV1,
    ConversationStateV1,
    GenerativeRuntimeStatus,
)


def _intent(action: str, value: object = None) -> dict[str, object]:
    return {
        "intent": "DEVICE_ACTION_REQUEST",
        "language": "ENGLISH",
        "response_language": "ENGLISH",
        "room_reference": "Bedroom",
        "device_reference": "Bedroom Light",
        "requested_action": action,
        "parameter_value": value,
        "confirmation_state": "CONFIRMATION_REQUIRED",
        "execution_allowed": False,
    }


@pytest.mark.parametrize(
    ("action", "value"),
    (("TURN_ON", None), ("TURN_ON", "ON"), ("TURN_OFF", None), ("TURN_OFF", "OFF")),
)
def test_parameterless_power_action_serializes_with_null_value(action: str, value: object) -> None:
    intent = AssistantIntentV1.model_validate(_intent(action, value))
    assert intent.parameter_value is None
    assert intent.model_dump(mode="json")["parameter_value"] is None


@pytest.mark.parametrize(
    ("action", "value"),
    (
        ("TURN_ON", "OFF"),
        ("TURN_OFF", "ON"),
        ("TURN_OFF", 50),
        ("TURN_OFF", "23 degrees"),
        ("TURN_OFF", {"state": "OFF"}),
    ),
)
def test_conflicting_or_unrelated_power_values_fail_closed(action: str, value: object) -> None:
    with pytest.raises(ValidationError):
        AssistantIntentV1.model_validate(_intent(action, value))


def test_extra_power_parameter_fails_closed() -> None:
    with pytest.raises(ValidationError):
        AssistantIntentV1.model_validate({**_intent("TURN_OFF", "OFF"), "parameters": {"mode": "OFF"}})


@pytest.mark.parametrize(
    ("action", "value"),
    (
        ("SET_BRIGHTNESS", 40),
        ("SET_TEMPERATURE", 23),
        ("SET_POSITION", 40),
        ("SET_FAN_SPEED", "AUTO"),
        ("SET_MODE", "COOL"),
    ),
)
def test_parameterized_capabilities_keep_their_values(action: str, value: object) -> None:
    assert AssistantIntentV1.model_validate(_intent(action, value)).parameter_value == value


def test_hosted_adapter_normalizes_redundant_value_before_semantic_plan(monkeypatch: pytest.MonkeyPatch) -> None:
    import httpx

    class FakeResponse:
        status_code = 200

        @staticmethod
        def json() -> dict[str, object]:
            return {"choices": [{"message": {"content": json.dumps(_intent("TURN_OFF", "OFF"))}}]}

    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: FakeResponse())
    provider = HostedOpenAICompatibleProvider(GenerativeConfig(
        provider="hosted_openai_compatible",
        model="test-only-model",
        api_key=SecretStr("test-only-key"),
        base_url="https://provider.invalid/v1",
        max_retries=0,
    ))
    result = provider.generate_structured(
        user_text="Switch off the bedroom light.",
        state=ConversationStateV1(property_context_id="local-test-property"),
        context={"language": "ENGLISH"},
    )
    assert result.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert result.intent is not None
    assert result.intent.parameter_value is None
    assert result.intent.model_dump(mode="json")["parameter_value"] is None
    assert provider.classification_prompt_version == "casahost-classifier-v12"


def test_strict_provider_schema_remains_closed() -> None:
    schema = build_strict_provider_schema(AssistantIntentV1)
    assert schema["additionalProperties"] is False
    assert audit_strict_schema(schema) == []
