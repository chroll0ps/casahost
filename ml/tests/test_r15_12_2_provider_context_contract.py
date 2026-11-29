from __future__ import annotations

import json

from pydantic import SecretStr, TypeAdapter

from casahost_ml.generative.config import GenerativeConfig
from casahost_ml.generative.providers.hosted import HostedOpenAICompatibleProvider
from casahost_ml.generative.schemas import (
    AssistantContextDirectiveV1,
    AssistantContextReferenceV1,
    AssistantIntentCategory,
    AssistantIntentV1,
    ConversationStateV1,
    GenerativeRuntimeStatus,
    LanguageProfileV1,
    PendingPlanActionV1,
    RequestedAction,
    SemanticReferenceKindV1,
)


def _config() -> GenerativeConfig:
    return GenerativeConfig(
        provider="hosted_openai_compatible",
        model="test-model",
        api_key=SecretStr("test-only-key"),
        base_url="https://provider.invalid/v1",
        max_retries=0,
    )


def _payload(**updates: object) -> dict[str, object]:
    value: dict[str, object] = {
        "intent": "DEVICE_ACTION_REQUEST",
        "language": "ENGLISH",
        "response_language": "ENGLISH",
        "room_reference": "Bedroom",
        "device_reference": "Main Light",
        "requested_action": "TURN_OFF",
        "needs_clarification": False,
        "confirmation_state": "CONFIRMATION_REQUIRED",
        "execution_allowed": False,
        "safety_reason": "R15.1_FOUNDATION_NON_EXECUTING",
    }
    value.update(updates)
    return value


def _response(payload: dict[str, object]):
    class FakeResponse:
        status_code = 200

        @staticmethod
        def json():
            return {"choices": [{"message": {"content": json.dumps(payload)}}]}

    return FakeResponse()


def test_reference_contract_supports_ordinal_and_follow_up_directives() -> None:
    reference = TypeAdapter(AssistantContextReferenceV1).validate_python({
        "kind": SemanticReferenceKindV1.LAST_RESULT_ITEM,
        "ordinal": 2,
    })
    directive = AssistantContextDirectiveV1(
        reuse_previous_operation=True,
        reuse_previous_capability=True,
        parameter_override=22,
        target_replacement=True,
        pending_plan_action=PendingPlanActionV1.MODIFY_PENDING_PLAN,
    )
    intent = AssistantIntentV1(
        intent=AssistantIntentCategory.DEVICE_ACTION_REQUEST,
        language=LanguageProfileV1.ENGLISH,
        response_language=LanguageProfileV1.ENGLISH,
        requested_action=RequestedAction.TURN_OFF,
        context_reference=reference,
        context_directive=directive,
    )
    assert intent.context_reference.kind == SemanticReferenceKindV1.LAST_RESULT_ITEM
    assert intent.context_reference.ordinal == 2
    assert intent.context_directive.reuse_previous_operation is True


def test_reference_contract_rejects_invalid_ordinal_shape() -> None:
    import pytest

    adapter = TypeAdapter(AssistantContextReferenceV1)
    with pytest.raises(ValueError):
        adapter.validate_python({"kind": SemanticReferenceKindV1.LAST_RESULT_ITEM})
    with pytest.raises(ValueError):
        adapter.validate_python({"kind": SemanticReferenceKindV1.LAST_ROOM, "ordinal": 1, "reference": "Bedroom"})


def test_provider_input_separates_authority_from_conversational_hints(monkeypatch) -> None:
    import httpx

    captured: list[dict[str, object]] = []
    monkeypatch.setattr(httpx, "post", lambda *_args, **kwargs: (captured.append(kwargs["json"]) or _response({
        "intent": "CLARIFICATION",
        "language": "ENGLISH",
        "response_language": "ENGLISH",
        "needs_clarification": True,
        "clarification_question": "Which action do you mean?",
        "confirmation_state": "NO_CONFIRMATION_REQUIRED",
        "execution_allowed": False,
        "safety_reason": "R15.1_FOUNDATION_NON_EXECUTING",
    })))

    provider = HostedOpenAICompatibleProvider(_config())
    result = provider.generate_structured(
        user_text="turn it off",
        state=ConversationStateV1(property_context_id="property-a"),
        context={
            "language": "ENGLISH",
            "property_scope": "property-a",
            "semantic_context_contract": "assistant-semantic-context-v3",
            "semantic_context_version": "4",
            "context_expires_at": "2099-01-01T00:00:00+00:00",
            "last_room_reference": "Bedroom",
            "last_device_reference": "Main Light",
            "last_operation": "TURN_OFF",
            "last_capability": "POWER",
            "last_result_set": "Main Light | Night Light",
            "referents": "device:Main Light|room:Bedroom",
            "secret": "must-not-be-forwarded",
        },
    )

    assert len(captured) == 2
    first_request = captured[0]
    repair_request = captured[1]
    user_payload = json.loads(first_request["messages"][1]["content"])
    assert user_payload["current_owner_request"] == "turn it off"
    assert user_payload["authoritative_spring_context"]["property_scope"] == "property-a"
    assert user_payload["conversational_context_hints"]["last_device_reference"] == "Main Light"
    assert "secret" not in json.dumps(user_payload)
    assert "context_repair_pass" not in user_payload
    repair_payload = json.loads(repair_request["messages"][1]["content"])
    assert repair_payload["context_repair_pass"]["attempt"] == 1
    assert "secret" not in json.dumps(repair_payload)
    assert result.context_resolution == "REPAIR_PASS_FAILED"


def test_provider_uses_at_most_one_context_repair_pass(monkeypatch) -> None:
    import httpx

    calls: list[dict[str, object]] = []
    responses = [
        _response({
            "intent": "CLARIFICATION",
            "language": "ENGLISH",
            "response_language": "ENGLISH",
            "needs_clarification": True,
            "clarification_question": "Which device?",
            "confirmation_state": "NO_CONFIRMATION_REQUIRED",
            "execution_allowed": False,
            "safety_reason": "R15.1_FOUNDATION_NON_EXECUTING",
        }),
        _response(_payload(
            context_reference={"kind": "LAST_RESOLVED_RESOURCE", "reference": "Main Light"},
            context_directive={"reuse_previous_operation": True},
        )),
    ]

    def capture(*_args, **kwargs):
        calls.append(kwargs["json"])
        return responses.pop(0)

    monkeypatch.setattr(httpx, "post", capture)
    result = HostedOpenAICompatibleProvider(_config()).generate_structured(
        user_text="turn it off",
        state=ConversationStateV1(property_context_id="property-a"),
        context={
            "language": "ENGLISH",
            "property_scope": "property-a",
            "context_expires_at": "2099-01-01T00:00:00+00:00",
            "last_device_reference": "Main Light",
            "last_operation": "TURN_OFF",
        },
    )
    assert len(calls) == 2
    assert "casahost_context_repair" not in calls[1]
    assert "context_repair_pass" not in json.loads(calls[0]["messages"][1]["content"])
    repair_payload = json.loads(calls[1]["messages"][1]["content"])
    assert repair_payload["context_repair_pass"]["attempt"] == 1
    assert result.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert result.context_resolution == "REPAIR_PASS_RESOLVED"
    assert result.intent.context_reference.kind == SemanticReferenceKindV1.LAST_RESOLVED_RESOURCE
    assert result.intent.execution_allowed is False


def test_provider_marks_bounded_repair_that_still_clarifies(monkeypatch) -> None:
    import httpx

    calls: list[dict[str, object]] = []
    clarification = _response({
        "intent": "CLARIFICATION",
        "language": "ENGLISH",
        "response_language": "ENGLISH",
        "needs_clarification": True,
        "clarification_question": "Which device?",
        "confirmation_state": "NO_CONFIRMATION_REQUIRED",
        "execution_allowed": False,
        "safety_reason": "R15.1_FOUNDATION_NON_EXECUTING",
    })

    def capture(*_args, **kwargs):
        calls.append(kwargs["json"])
        return clarification

    monkeypatch.setattr(httpx, "post", capture)
    result = HostedOpenAICompatibleProvider(_config()).generate_structured(
        user_text="turn it off",
        state=ConversationStateV1(property_context_id="property-a"),
        context={
            "language": "ENGLISH",
            "property_scope": "property-a",
            "context_expires_at": "2099-01-01T00:00:00+00:00",
            "last_device_reference": "Main Light",
            "last_operation": "TURN_OFF",
        },
    )

    assert len(calls) == 2
    assert json.loads(calls[1]["messages"][1]["content"])["context_repair_pass"]["attempt"] == 1
    assert result.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert result.intent is not None and result.intent.intent == AssistantIntentCategory.CLARIFICATION
    assert result.context_resolution == "REPAIR_PASS_FAILED"


def test_expired_context_does_not_trigger_repair(monkeypatch) -> None:
    import httpx

    calls = {"count": 0}

    def capture(*_args, **kwargs):
        calls["count"] += 1
        return _response({
            "intent": "CLARIFICATION",
            "language": "ENGLISH",
            "response_language": "ENGLISH",
            "needs_clarification": True,
            "clarification_question": "Which device?",
            "confirmation_state": "NO_CONFIRMATION_REQUIRED",
            "execution_allowed": False,
            "safety_reason": "R15.1_FOUNDATION_NON_EXECUTING",
        })

    monkeypatch.setattr(httpx, "post", capture)
    result = HostedOpenAICompatibleProvider(_config()).generate_structured(
        user_text="turn it off",
        state=ConversationStateV1(property_context_id="property-a"),
        context={
            "language": "ENGLISH",
            "property_scope": "property-a",
            "context_expires_at": "2000-01-01T00:00:00+00:00",
            "last_device_reference": "Main Light",
        },
    )
    assert calls["count"] == 1
    assert result.context_resolution == "CLARIFICATION"
