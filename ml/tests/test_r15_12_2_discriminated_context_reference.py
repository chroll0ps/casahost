from __future__ import annotations

import json

import pytest
from pydantic import SecretStr, TypeAdapter, ValidationError

from casahost_ml.generative.config import GenerativeConfig
from casahost_ml.generative.providers.hosted import HostedOpenAICompatibleProvider
from casahost_ml.generative.providers.schema_compat import audit_strict_schema, build_strict_provider_schema
from casahost_ml.generative.schemas import (
    AssistantContextReferenceV1,
    AssistantIntentV1,
    ConversationStateV1,
    GenerativeRuntimeStatus,
)


_BASE_INTENT = {
    "intent": "DEVICE_ACTION_REQUEST",
    "language": "ENGLISH",
    "response_language": "ENGLISH",
    "needs_clarification": False,
    "confirmation_state": "CONFIRMATION_REQUIRED",
    "execution_allowed": False,
}


@pytest.mark.parametrize("ordinal", [1, 2, 3])
def test_result_set_item_is_a_valid_one_based_discriminated_reference(ordinal: int) -> None:
    intent = AssistantIntentV1.model_validate({
        **_BASE_INTENT,
        "context_reference": {"kind": "LAST_RESULT_ITEM", "ordinal": ordinal},
    })
    assert intent.context_reference.kind == "LAST_RESULT_ITEM"
    assert intent.context_reference.ordinal == ordinal


@pytest.mark.parametrize(
    "reference",
    [
        {"kind": "EXPLICIT_RESOURCE", "reference": "E2E Light A"},
        {"kind": "LAST_RESOLVED_RESOURCE", "reference": "E2E Light A"},
        {"kind": "LAST_RESOLVED_RESOURCE", "reference": None},
        {"kind": "LAST_ROOM", "reference": "Bedroom"},
        {"kind": "PENDING_PLAN", "reference": "plan-reference"},
    ],
)
def test_non_ordinal_reference_variants_validate(reference: dict[str, object]) -> None:
    parsed = TypeAdapter(AssistantContextReferenceV1).validate_python(reference)
    assert parsed.kind == reference["kind"]


@pytest.mark.parametrize(
    "reference",
    [
        {"reference": "Bedroom"},  # missing discriminator
        {"kind": "UNKNOWN_REFERENCE", "reference": "Bedroom"},
        {"kind": "LAST_RESULT_ITEM"},  # missing ordinal
        {"kind": "LAST_RESULT_ITEM", "ordinal": 0},
        {"kind": "LAST_RESULT_ITEM", "ordinal": 2, "reference": "Light A"},  # legacy overlapping shape
        {"kind": "EXPLICIT_RESOURCE"},  # missing nested resource
        {"kind": "LAST_ROOM", "reference": "Bedroom", "ordinal": 1},
    ],
)
def test_invalid_discriminated_reference_shapes_fail_closed(reference: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        AssistantIntentV1.model_validate({**_BASE_INTENT, "context_reference": reference})


def test_generated_provider_schema_has_closed_disjoint_variants() -> None:
    schema = build_strict_provider_schema(AssistantIntentV1)
    assert audit_strict_schema(schema) == []
    context_schema = schema["properties"]["context_reference"]
    assert "anyOf" in context_schema
    definitions = schema["$defs"]
    expected = {
        "ExplicitResourceReferenceV1": ("EXPLICIT_RESOURCE", ["kind", "reference"]),
        "LastResolvedResourceReferenceV1": ("LAST_RESOLVED_RESOURCE", ["kind", "reference"]),
        "LastResultItemReferenceV1": ("LAST_RESULT_ITEM", ["kind", "ordinal"]),
        "LastRoomReferenceV1": ("LAST_ROOM", ["kind", "reference"]),
        "PendingPlanReferenceV1": ("PENDING_PLAN", ["kind", "reference"]),
    }
    for name, (kind, required) in expected.items():
        variant = definitions[name]
        assert variant["additionalProperties"] is False
        assert variant["required"] == required
        assert variant["properties"]["kind"]["enum"] == [kind]
    # Transport schema intentionally uses provider-compatible anyOf, not
    # Pydantic's oneOf/discriminator annotation; the unique kind enum remains.
    assert "oneOf" not in json.dumps(schema)


@pytest.mark.parametrize("language", ["FRENCH", "ARABIC"])
def test_ordinal_reference_parses_in_localized_mock_provider_outputs(
    monkeypatch: pytest.MonkeyPatch, language: str
) -> None:
    import httpx

    class Response:
        status_code = 200

        @staticmethod
        def json() -> dict[str, object]:
            return {"choices": [{"message": {"content": json.dumps({
                **_BASE_INTENT,
                "language": language,
                "response_language": language,
                "context_reference": {"kind": "LAST_RESULT_ITEM", "ordinal": 2},
            })}}]}

    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: Response())
    provider = HostedOpenAICompatibleProvider(GenerativeConfig(
        provider="hosted_openai_compatible",
        model="test-model",
        api_key=SecretStr("test-only-key"),
        base_url="https://provider.invalid/v1",
        max_retries=0,
    ))
    result = provider.generate_structured(
        user_text="synthetic ordinal test",
        state=ConversationStateV1(property_context_id="property-a"),
        context={"language": language, "last_result_set": "Light A | Light B"},
    )
    assert result.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert result.intent.context_reference.kind == "LAST_RESULT_ITEM"
    assert result.intent.context_reference.ordinal == 2


@pytest.mark.parametrize(
    "reference",
    [
        {"kind": "LAST_RESULT_ITEM"},
        {"kind": "LAST_RESULT_ITEM", "ordinal": 2, "reference": "private-provider-value"},
        {"kind": "UNKNOWN_REFERENCE", "reference": "Bedroom"},
        {"kind": "EXPLICIT_RESOURCE"},
    ],
)
def test_provider_schema_failure_has_safe_field_path_and_no_raw_content(
    monkeypatch: pytest.MonkeyPatch, reference: dict[str, object]
) -> None:
    import httpx

    secret = "private-provider-value"
    reasoning = "private-reasoning-sentinel"

    class Response:
        status_code = 200

        @staticmethod
        def json() -> dict[str, object]:
            content = json.dumps({**_BASE_INTENT, "context_reference": reference})
            return {"choices": [{"message": {
                "content": content,
                "reasoning": reasoning,
                "reasoning_details": [{"text": secret}],
            }}]}

    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: Response())
    provider = HostedOpenAICompatibleProvider(GenerativeConfig(
        provider="hosted_openai_compatible",
        model="test-model",
        api_key=SecretStr("unit-test-key"),
        base_url="https://provider.invalid/v1",
        max_retries=0,
    ))
    result = provider.generate_structured(
        user_text="synthetic contract test",
        state=ConversationStateV1(),
        context={"language": "ENGLISH"},
    )
    assert result.status == GenerativeRuntimeStatus.LLM_INVALID_RESPONSE
    assert result.safe_validation_diagnostics
    diagnostic = result.safe_validation_diagnostics[0]
    assert diagnostic.category == "INVALID_CONTEXT_REFERENCE_SHAPE"
    assert diagnostic.json_path.startswith("#/context_reference")
    assert diagnostic.provider_outcome == "PROVIDER_SCHEMA_FAILURE"
    if reference.get("kind") == "UNKNOWN_REFERENCE":
        assert diagnostic.json_path == "#/context_reference"
        assert diagnostic.actual_type == "object"
    else:
        assert diagnostic.json_path.startswith("#/context_reference/")
    serialized = result.model_dump_json()
    assert secret not in serialized and reasoning not in serialized
    assert "reasoning_details" not in serialized
