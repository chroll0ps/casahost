from pathlib import Path

from fastapi.testclient import TestClient

from casahost_ml.api.app import create_app
from casahost_ml.api.config import ServiceConfig
from casahost_ml.generative.providers.base import CasahostLlmProvider
from casahost_ml.generative.schemas import (
    AssistantIntentCategory,
    AssistantIntentV1,
    ConversationStateV1,
    GenerativeRuntimeStatus,
    LanguageProfileV1,
    ProviderStructuredResult,
    SafeValidationDiagnosticV1,
)


class _SemanticFixtureProvider(CasahostLlmProvider):
    name = "deterministic_semantic_fixture"

    def generate_structured(self, *, user_text: str, state: ConversationStateV1, context: dict[str, str]):
        if user_text == "schema diagnostic fixture":
            return ProviderStructuredResult(
                status=GenerativeRuntimeStatus.LLM_INVALID_RESPONSE,
                provider=self.name,
                model="fixture",
                safe_error_code="SCHEMA_VALIDATION_FAILED",
                safe_validation_diagnostics=[SafeValidationDiagnosticV1(
                    category="INVALID_ENUM",
                    json_path="#/intent",
                    schema_path="#/properties/intent",
                    expected_contract="enum",
                    actual_type="string",
                    invalid_enum_field="intent",
                )],
            )
        intent = AssistantIntentV1(
            intent=AssistantIntentCategory.ROOM_QUERY,
            language=LanguageProfileV1.ENGLISH,
            response_language=LanguageProfileV1.ENGLISH,
            safety_reason="TEST_ONLY_TYPED_INTERPRETATION",
        )
        return ProviderStructuredResult(
            status=GenerativeRuntimeStatus.LLM_AVAILABLE,
            intent=intent,
            provider=self.name,
            model="fixture",
        )


def _client() -> TestClient:
    root = Path(__file__).parents[1]
    return TestClient(
        create_app(
            ServiceConfig(
                service_token="semantic-test-token",
                model_root=root / "artifacts" / "r5_3-final2",
                recommendation_root=root / "artifacts" / "r4-real",
            ),
            semantic_provider=_SemanticFixtureProvider(),
        )
    )


def test_semantic_plan_is_authorized_and_property_scoped():
    with _client() as api:
        response = api.post(
            "/internal/v1/properties/property-a/assistant/semantic-plan",
            headers={"Authorization": "Bearer semantic-test-token"},
            json={"text": "What rooms are here?", "language": "ENGLISH"},
        )
        assert response.status_code == 200
        body = response.json()
        assert body["property_reference"] == "property-a"
        assert body["intent"]["intent"] == "ROOM_QUERY"
        assert body["provider"] == "deterministic_semantic_fixture"


def test_semantic_plan_rejects_missing_internal_authentication():
    with _client() as api:
        response = api.post(
            "/internal/v1/properties/property-a/assistant/semantic-plan",
            json={"text": "What rooms are here?"},
        )
        assert response.status_code == 401


def test_semantic_plan_returns_only_sanitized_schema_diagnostics():
    with _client() as api:
        response = api.post(
            "/internal/v1/properties/property-a/assistant/semantic-plan",
            headers={"Authorization": "Bearer semantic-test-token"},
            json={"text": "schema diagnostic fixture", "language": "ENGLISH"},
        )
        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "LLM_INVALID_RESPONSE"
        assert body["safe_error_code"] == "SCHEMA_VALIDATION_FAILED"
        assert body["safe_validation_diagnostics"][0]["category"] == "INVALID_ENUM"
        assert body["safe_validation_diagnostics"][0]["json_path"] == "#/intent"
        assert "reasoning" not in response.text
        assert "provider response" not in response.text
