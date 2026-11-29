from __future__ import annotations

import json

import pytest
from pydantic import SecretStr

from casahost_ml.generative.config import GenerativeConfig
from casahost_ml.generative.providers.hosted import HostedOpenAICompatibleProvider
from casahost_ml.generative.schemas import (
    AssistantIntentCategory,
    ConversationStateV1,
    GenerativeRuntimeStatus,
    LanguageProfileV1,
    RequestedAction,
    SemanticReferenceKindV1,
)


_LANGUAGE_TURNS = (
    (LanguageProfileV1.ENGLISH, "Apply the requested change to the indexed item."),
    (LanguageProfileV1.FRENCH, "Applique le changement demandé à l’élément indiqué."),
    (LanguageProfileV1.ARABIC, "طبّق التغيير المطلوب على العنصر المحدد."),
    (LanguageProfileV1.DARIJA_ARABIC, "دير التغيير المطلوب للعنصر المحدد."),
    (LanguageProfileV1.DARIJA_LATIN, "dir taghyir li tlab l element li m3elem."),
    (LanguageProfileV1.DARIJA_MIXED_FRENCH, "dir le changement demandé l’élément li m3elem."),
)


def _provider() -> HostedOpenAICompatibleProvider:
    return HostedOpenAICompatibleProvider(GenerativeConfig(
        provider="hosted_openai_compatible",
        model="test-model",
        api_key=SecretStr("local-test-only"),
        base_url="https://provider.invalid/v1",
        max_retries=0,
    ))


def _provider_response(intent: dict[str, object]):
    class FakeResponse:
        status_code = 200

        @staticmethod
        def json() -> dict[str, object]:
            return {"choices": [{"message": {"content": json.dumps(intent, ensure_ascii=False)}}]}

    return FakeResponse()


@pytest.mark.parametrize("language,request_text", _LANGUAGE_TURNS)
def test_action_operation_and_ordinal_target_are_independent_typed_axes(
    monkeypatch: pytest.MonkeyPatch,
    language: LanguageProfileV1,
    request_text: str,
) -> None:
    import httpx

    canonical_plan = {
        "intent": "DEVICE_ACTION_REQUEST",
        "language": language.value,
        "response_language": language.value,
        "requested_action": "TURN_OFF",
        "needs_clarification": False,
        "confirmation_state": "CONFIRMATION_REQUIRED",
        "execution_allowed": False,
        "context_reference": {"kind": "LAST_RESULT_ITEM", "ordinal": 3},
    }
    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: _provider_response(canonical_plan))
    provider = _provider()

    result = provider.generate_structured(
        user_text=request_text,
        state=ConversationStateV1(property_context_id="property-safe"),
        context={
            "language": language.value,
            "property_scope": "property-safe",
            "semantic_context_version": "8",
            "context_expires_at": "2099-01-01T00:00:00+00:00",
            "last_intent": "DEVICE_QUERY",
            "last_result_set": "Device North | Device West | Device East | Device South | Device Annex",
        },
    )

    assert result.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert result.intent is not None
    assert result.intent.intent == AssistantIntentCategory.DEVICE_ACTION_REQUEST
    assert result.intent.requested_action == RequestedAction.TURN_OFF
    assert result.intent.context_reference.kind == SemanticReferenceKindV1.LAST_RESULT_ITEM
    assert result.intent.context_reference.ordinal == 3
    assert result.intent.execution_allowed is False


def test_parameterized_ordinal_action_keeps_operation_parameter_and_reference(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import httpx

    plan = {
        "intent": "DEVICE_ACTION_REQUEST",
        "language": "ENGLISH",
        "response_language": "ENGLISH",
        "requested_action": "SET_BRIGHTNESS",
        "parameter_value": 40,
        "needs_clarification": False,
        "confirmation_state": "CONFIRMATION_REQUIRED",
        "execution_allowed": False,
        "context_reference": {"kind": "LAST_RESULT_ITEM", "ordinal": 2},
    }
    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: _provider_response(plan))
    result = _provider().generate_structured(
        user_text="Set the indexed item to the requested brightness.",
        state=ConversationStateV1(property_context_id="property-safe"),
        context={"language": "ENGLISH", "last_result_set": "Lamp North | Lamp South"},
    )
    assert result.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert result.intent is not None
    assert result.intent.intent == AssistantIntentCategory.DEVICE_ACTION_REQUEST
    assert result.intent.requested_action == RequestedAction.SET_BRIGHTNESS
    assert result.intent.parameter_value == 40
    assert result.intent.context_reference.kind == SemanticReferenceKindV1.LAST_RESULT_ITEM
    assert result.intent.context_reference.ordinal == 2


@pytest.mark.parametrize(
    "intent,action",
    [
        (AssistantIntentCategory.DEVICE_QUERY, None),
        (AssistantIntentCategory.DEVICE_ACTION_REQUEST, RequestedAction.TURN_OFF),
    ],
)
def test_read_only_and_mutating_ordinal_plans_remain_distinct(
    monkeypatch: pytest.MonkeyPatch,
    intent: AssistantIntentCategory,
    action: RequestedAction | None,
) -> None:
    import httpx

    plan = {
        "intent": intent.value,
        "language": "FRENCH",
        "response_language": "FRENCH",
        "requested_action": action.value if action else None,
        "needs_clarification": False,
        "confirmation_state": "CONFIRMATION_REQUIRED" if action else "NO_CONFIRMATION_REQUIRED",
        "execution_allowed": False,
        "context_reference": {"kind": "LAST_RESULT_ITEM", "ordinal": 2},
    }
    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: _provider_response(plan))
    result = _provider().generate_structured(
        user_text="Synthetic contextual ordinal contract input.",
        state=ConversationStateV1(property_context_id="property-safe"),
        context={"language": "FRENCH", "last_result_set": "Lamp North | Lamp South"},
    )
    assert result.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert result.intent is not None
    assert result.intent.intent == intent
    assert result.intent.requested_action == action
    assert result.intent.context_reference.kind == SemanticReferenceKindV1.LAST_RESULT_ITEM
    assert result.intent.context_reference.ordinal == 2
    assert result.intent.execution_allowed is False


def test_prompt_v9_separates_current_action_from_contextual_target_and_has_no_ordinal_conflict() -> None:
    provider = _provider()
    prompt = provider.classification_system_prompt

    assert provider.classification_prompt_version == "casahost-classifier-v12"
    assert "current-turn action and the target/reference as independent" in prompt
    assert "DEVICE_QUERY is only for information, inventory," in prompt
    assert 'context_reference={"kind":"LAST_RESULT_ITEM","ordinal":N}' in prompt
    assert "do not put it in" in prompt and "device_reference" in prompt
    assert "emit that entry as the reference" not in prompt


def test_provider_payload_keeps_current_request_ordered_context_and_action_schema_distinct() -> None:
    provider = _provider()
    payload = provider._build_payload(
        user_text="A synthetic operation targeting an indexed resource.",
        context={
            "language": "ENGLISH",
            "property_scope": "property-safe",
            "semantic_context_version": "9",
            "context_expires_at": "2099-01-01T00:00:00+00:00",
            "last_intent": "DEVICE_QUERY",
            "last_result_set": "Device North | Device West | Device East",
        },
        repair_of=None,
    )
    request = json.loads(payload["messages"][1]["content"])
    assert request["current_owner_request"] == "A synthetic operation targeting an indexed resource."
    assert request["conversational_context_hints"]["last_result_set"] == "Device North | Device West | Device East"
    assert request["authoritative_spring_context"]["property_scope"] == "property-safe"
    assert request["authoritative_spring_context"]["semantic_context_version"] == "9"

    schema = payload["response_format"]["json_schema"]["schema"]
    assert "TURN_OFF" in schema["properties"]["requested_action"]["enum"]
    assert "SET_BRIGHTNESS" in schema["properties"]["requested_action"]["enum"]
    reference_variants = schema["properties"]["context_reference"]["anyOf"]
    result_item = next(
        schema["$defs"][variant["$ref"].rsplit("/", 1)[-1]]
        for variant in reference_variants
        if schema["$defs"][variant["$ref"].rsplit("/", 1)[-1]]["properties"]["kind"]["enum"] == ["LAST_RESULT_ITEM"]
    )
    assert result_item["required"] == ["kind", "ordinal"]
    assert result_item["properties"]["ordinal"]["minimum"] == 1
