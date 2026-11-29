from __future__ import annotations

import hashlib
import json
from pathlib import Path

import httpx
from fastapi.testclient import TestClient
from pydantic import SecretStr

from casahost_ml.api.app import create_app
from casahost_ml.api.config import ServiceConfig
from casahost_ml.generative.config import GenerativeConfig
from casahost_ml.generative.providers.base import CasahostLlmProvider
from casahost_ml.generative.providers.hosted import HostedOpenAICompatibleProvider
from casahost_ml.generative.schemas import (
    AssistantIntentCategory,
    AssistantIntentV1,
    AssistantSemanticPlanV1,
    ConversationStateV1,
    GenerativeRuntimeStatus,
    LanguageProfileV1,
    ProviderStructuredResult,
    SafeProviderAttemptDiagnosticsV1,
)


def _provider() -> HostedOpenAICompatibleProvider:
    return HostedOpenAICompatibleProvider(GenerativeConfig(
        provider="hosted_openai_compatible",
        model="test-model",
        api_key=SecretStr("boundary-test-secret"),
        base_url="https://provider.invalid/v1",
        max_retries=0,
    ))


class _Response:
    status_code = 200

    @staticmethod
    def json() -> dict[str, object]:
        return {"choices": [{"message": {"content": json.dumps({
            "intent": "DEVICE_ACTION_REQUEST",
            "language": "FRENCH",
            "response_language": "FRENCH",
            "requested_action": "TURN_OFF",
            "needs_clarification": False,
            "confirmation_state": "CONFIRMATION_REQUIRED",
            "execution_allowed": False,
            "context_reference": {"kind": "LAST_RESULT_ITEM", "ordinal": 3},
        })}}]}


def test_hosted_boundary_records_only_typed_result_and_current_request_facts(monkeypatch) -> None:
    captured: list[dict[str, object]] = []

    def post(*_args, **kwargs):
        captured.append(kwargs["json"])
        return _Response()

    monkeypatch.setattr(httpx, "post", post)
    provider = _provider()
    current_turn = "synthetic turn text that must not be persisted"
    result = provider.generate_structured(
        user_text=current_turn,
        state=ConversationStateV1(property_context_id="property-safe"),
        context={
            "language": "FRENCH",
            "property_scope": "property-safe",
            "semantic_context_version": "9",
            "context_expires_at": "2099-01-01T00:00:00+00:00",
            "last_intent": "DEVICE_QUERY",
            "last_result_set": "E2E AC A | E2E Curtain A | E2E Light A | E2E Light B | E2E Office Light A",
        },
    )

    assert result.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert result.safe_provider_diagnostics is not None
    diagnostics = result.safe_provider_diagnostics
    assert diagnostics.prompt_version == "casahost-classifier-v12"
    assert diagnostics.prompt_template_sha256 == hashlib.sha256(
        provider.classification_system_prompt.encode("utf-8")
    ).hexdigest()
    assert diagnostics.provider_intent == "DEVICE_ACTION_REQUEST"
    assert diagnostics.provider_operation == "TURN_OFF"
    assert diagnostics.provider_context_reference_kind == "LAST_RESULT_ITEM"
    assert diagnostics.provider_context_reference_ordinal == 3
    assert diagnostics.request_current_turn_present is True
    assert diagnostics.request_result_set_present is True
    assert diagnostics.request_result_set_count == 5
    assert diagnostics.request_ordinal_context_available is True
    assert diagnostics.request_device_action_capability_present is True

    payload = captured[0]
    assert payload["messages"][0]["content"] == provider.classification_system_prompt
    request = json.loads(payload["messages"][1]["content"])
    assert request["current_owner_request"] == current_turn
    assert request["language"] == "FRENCH"
    assert request["conversational_context_hints"]["last_result_set"].count("|") == 4
    assert "LAST_RESULT_ITEM" in provider.classification_system_prompt
    assert "TURN_OFF" in payload["response_format"]["json_schema"]["schema"]["properties"]["requested_action"]["enum"]

    safe_json = diagnostics.model_dump_json()
    assert current_turn not in safe_json
    assert "boundary-test-secret" not in safe_json
    assert "Authorization" not in safe_json
    assert "reasoning" not in safe_json.casefold()
    assert "prompt" not in safe_json.casefold().replace("prompt_version", "").replace("prompt_template_sha256", "")


def test_boundary_trace_handles_non_ordinal_reference_variants(monkeypatch) -> None:
    plan = {
        "intent": "DEVICE_ACTION_REQUEST",
        "language": "ENGLISH",
        "response_language": "ENGLISH",
        "requested_action": "TURN_OFF",
        "needs_clarification": False,
        "confirmation_state": "CONFIRMATION_REQUIRED",
        "execution_allowed": False,
        "context_reference": {"kind": "LAST_RESOLVED_RESOURCE", "reference": "Lamp North"},
    }
    class NonOrdinalResponse:
        status_code = 200

        @staticmethod
        def json() -> dict[str, object]:
            return {"choices": [{"message": {"content": json.dumps(plan)}}]}

    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: NonOrdinalResponse())
    result = _provider().generate_structured(
        user_text="synthetic contextual action",
        state=ConversationStateV1(property_context_id="property-safe"),
        context={"language": "ENGLISH", "last_device_reference": "Lamp North"},
    )
    assert result.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert result.safe_provider_diagnostics is not None
    assert result.safe_provider_diagnostics.provider_context_reference_kind == "LAST_RESOLVED_RESOURCE"
    assert result.safe_provider_diagnostics.provider_context_reference_ordinal is None


class _TraceProvider(CasahostLlmProvider):
    name = "hosted_openai_compatible"

    def generate_structured(self, *, user_text: str, state: ConversationStateV1, context):
        intent = AssistantIntentV1(
            intent=AssistantIntentCategory.DEVICE_ACTION_REQUEST,
            language=LanguageProfileV1.FRENCH,
            response_language=LanguageProfileV1.FRENCH,
            requested_action="TURN_OFF",
            confirmation_state="CONFIRMATION_REQUIRED",
            execution_allowed=False,
            context_reference={"kind": "LAST_RESULT_ITEM", "ordinal": 3},
        )
        diagnostics = SafeProviderAttemptDiagnosticsV1(
            provider_attempt_count=1,
            rate_limit_retry_count=0,
            final_http_classification="HTTP_2XX",
            prompt_version="casahost-classifier-v9",
            prompt_template_sha256="a" * 64,
            provider_intent="DEVICE_ACTION_REQUEST",
            provider_operation="TURN_OFF",
            provider_context_reference_kind="LAST_RESULT_ITEM",
            provider_context_reference_ordinal=3,
            request_current_turn_present=True,
            request_result_set_present=True,
            request_result_set_count=5,
            request_ordinal_context_available=True,
            request_device_action_capability_present=True,
        )
        return ProviderStructuredResult(
            status=GenerativeRuntimeStatus.LLM_AVAILABLE,
            intent=intent,
            provider=self.name,
            model="fixture-model",
            context_resolution="FIRST_PASS_RESOLVED",
            safe_provider_diagnostics=diagnostics,
        )


def test_fastapi_plan_projection_and_json_response_keep_ordinal_shape() -> None:
    root = Path(__file__).parents[1]
    client = TestClient(create_app(
        ServiceConfig(
            service_token="internal-test-token",
            model_root=root / "artifacts" / "r5_3-final2",
            recommendation_root=root / "artifacts" / "r4-real",
        ),
        semantic_provider=_TraceProvider(),
    ))
    with client:
        response = client.post(
            "/internal/v1/properties/property-safe/assistant/semantic-plan",
            headers={"Authorization": "Bearer internal-test-token"},
            json={
                "text": "synthetic ordinal action",
                "language": "FRENCH",
                "conversation_id": "00000000-0000-0000-0000-000000000001",
                "context": {"last_result_set": "A | B | C"},
                "referents": [],
            },
        )

    assert response.status_code == 200
    body = response.json()
    assert body["intent"]["intent"] == "DEVICE_ACTION_REQUEST"
    assert body["intent"]["requested_action"] == "TURN_OFF"
    assert body["intent"]["context_reference"] == {"kind": "LAST_RESULT_ITEM", "ordinal": 3}
    assert body["safe_provider_diagnostics"]["provider_intent"] == "DEVICE_ACTION_REQUEST"
    assert body["safe_provider_diagnostics"]["ml_plan_intent"] == "DEVICE_ACTION_REQUEST"
    assert body["safe_provider_diagnostics"]["provider_operation"] == body["safe_provider_diagnostics"]["ml_plan_operation"] == "TURN_OFF"
    assert body["safe_provider_diagnostics"]["provider_context_reference_kind"] == body["safe_provider_diagnostics"]["ml_plan_context_reference_kind"] == "LAST_RESULT_ITEM"
    assert body["safe_provider_diagnostics"]["provider_context_reference_ordinal"] == body["safe_provider_diagnostics"]["ml_plan_context_reference_ordinal"] == 3

    plan = AssistantSemanticPlanV1.model_validate(body)
    serialized = plan.model_dump(mode="json")
    assert serialized["intent"]["context_reference"] == {"kind": "LAST_RESULT_ITEM", "ordinal": 3}
    assert "synthetic ordinal action" not in response.text
    assert "internal-test-token" not in response.text
    assert "reasoning" not in response.text.casefold()
