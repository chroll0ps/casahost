from __future__ import annotations

import json

import pytest
from pydantic import SecretStr

from casahost_ml.generative.config import GenerativeConfig
from casahost_ml.generative.providers.hosted import HostedOpenAICompatibleProvider
from casahost_ml.generative.schemas import ConversationStateV1, GenerativeRuntimeStatus


PRIVATE_SENTINEL = "private-provider-value-must-never-be-retained"
REASONING_SENTINEL = "private-reasoning-must-never-be-retained"


def _config() -> GenerativeConfig:
    return GenerativeConfig(
        provider="hosted_openai_compatible",
        model="test-model",
        api_key=SecretStr("test-only-secret"),
        base_url="https://provider.invalid/v1",
        max_retries=0,
    )


def _valid_payload() -> dict[str, object]:
    return {
        "intent": "PROPERTY_QUERY",
        "language": "ENGLISH",
        "response_language": "ENGLISH",
        "needs_clarification": False,
        "confirmation_state": "NO_CONFIRMATION_REQUIRED",
        "execution_allowed": False,
    }


def _invalid_payloads() -> list[tuple[str, dict[str, object], str, str]]:
    missing = _valid_payload()
    missing.pop("intent")

    wrong_type = _valid_payload()
    wrong_type["needs_clarification"] = []

    invalid_enum = _valid_payload()
    invalid_enum["intent"] = "UNLISTED_INTENT"

    additional = _valid_payload()
    additional["authorization_header"] = PRIVATE_SENTINEL

    nested_plan = _valid_payload()
    nested_plan["workflow_steps"] = [{
        "step_id": "step-1",
        "step_type": "UNLISTED_STEP",
        "property_context_reference": "property-a",
    }]

    invalid_context = _valid_payload()
    invalid_context["context_reference"] = {
        "kind": "LAST_RESULT_ITEM",
        "reference": "must-not-be-retained",
        "ordinal": 2,
    }

    return [
        ("missing", missing, "MISSING_REQUIRED_FIELD", "intent"),
        ("wrong_type", wrong_type, "WRONG_TYPE", "needs_clarification"),
        ("invalid_enum", invalid_enum, "INVALID_ENUM", "intent"),
        ("additional_property", additional, "ADDITIONAL_PROPERTY", "[REDACTED]"),
        ("nested_plan", nested_plan, "INVALID_NESTED_PLAN_FIELD", "workflow_steps"),
        ("context_reference", invalid_context, "INVALID_CONTEXT_REFERENCE_SHAPE", "context_reference"),
    ]


@pytest.mark.parametrize(("case", "payload", "category", "path_fragment"), _invalid_payloads())
def test_hosted_schema_failures_capture_only_safe_field_diagnostics(
    monkeypatch: pytest.MonkeyPatch,
    case: str,
    payload: dict[str, object],
    category: str,
    path_fragment: str,
) -> None:
    import httpx

    class FakeResponse:
        status_code = 200

        @staticmethod
        def json() -> dict[str, object]:
            return {
                "choices": [{
                    "message": {
                        "role": "assistant",
                        "content": json.dumps(payload),
                        "reasoning": REASONING_SENTINEL,
                        "reasoning_details": [{"text": PRIVATE_SENTINEL}],
                    }
                }],
                "usage": {"prompt_tokens": 10, "completion_tokens": 5},
            }

    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: FakeResponse())
    provider = HostedOpenAICompatibleProvider(_config())
    result = provider.generate_structured(
        user_text="safe synthetic test input",
        state=ConversationStateV1(),
        context={"language": "ENGLISH"},
    )

    assert result.status == GenerativeRuntimeStatus.LLM_INVALID_RESPONSE
    assert result.safe_error_code == "SCHEMA_VALIDATION_FAILED"
    assert result.intent is None
    assert len(result.safe_validation_diagnostics) == 1
    diagnostic = result.safe_validation_diagnostics[0]
    assert diagnostic.category == category
    assert diagnostic.provider_outcome == "PROVIDER_SCHEMA_FAILURE"
    assert path_fragment in diagnostic.json_path
    assert diagnostic.schema_path.startswith("#")

    serialized = result.model_dump_json()
    assert PRIVATE_SENTINEL not in serialized
    assert REASONING_SENTINEL not in serialized
    assert "authorization_header" not in serialized
    assert "reasoning_details" not in serialized
    response_diagnostics = json.dumps(provider.safe_response_diagnostics(), sort_keys=True)
    assert PRIVATE_SENTINEL not in response_diagnostics
    assert REASONING_SENTINEL not in response_diagnostics

    if case == "missing":
        assert diagnostic.missing_required_field == "intent"
    if case == "wrong_type":
        assert diagnostic.actual_type == "array"
        assert diagnostic.expected_contract == "boolean"
    if case == "invalid_enum":
        assert diagnostic.invalid_enum_field == "intent"
        assert diagnostic.expected_contract == "enum"
    if case == "additional_property":
        assert diagnostic.additional_property == "[REDACTED]"
    if case == "nested_plan":
        assert "/items/" in diagnostic.schema_path
    if case == "context_reference":
        assert diagnostic.actual_type == "string"
        assert diagnostic.json_path.endswith("/reference")
        assert "LastResultItemReferenceV1" in diagnostic.schema_path
