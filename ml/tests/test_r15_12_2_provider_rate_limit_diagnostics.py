from __future__ import annotations

import json
from email.utils import formatdate

import httpx
from pydantic import SecretStr

from casahost_ml.generative.config import GenerativeConfig
from casahost_ml.generative.policy import provider_context
from casahost_ml.generative.providers.hosted import HostedOpenAICompatibleProvider
from casahost_ml.generative.schemas import ConversationStateV1, GenerativeRuntimeStatus


class _Response:
    def __init__(self, status_code: int, body: dict[str, object] | None = None, headers: dict[str, str] | None = None):
        self.status_code = status_code
        self._body = body
        self.headers = headers or {}

    def json(self) -> dict[str, object]:
        if self._body is None:
            raise ValueError("no body")
        return self._body


def _valid_body() -> dict[str, object]:
    return {
        "choices": [{
            "message": {
                "content": json.dumps({
                    "intent": "ROOM_QUERY",
                    "language": "ENGLISH",
                    "response_language": "ENGLISH",
                    "needs_clarification": False,
                    "confirmation_state": "NO_CONFIRMATION_REQUIRED",
                    "execution_allowed": False,
                    "safety_reason": "R15.1_FOUNDATION_NON_EXECUTING",
                })
            }
        }]
    }


def _config(max_retries: int, circuit_failure_threshold: int = 5) -> GenerativeConfig:
    return GenerativeConfig(
        provider="hosted_openai_compatible",
        model="local-test-model",
        api_key=SecretStr("local-test-secret"),
        base_url="https://provider.invalid/v1",
        max_retries=max_retries,
        circuit_failure_threshold=circuit_failure_threshold,
    )


def _call(provider: HostedOpenAICompatibleProvider):
    text = "What rooms are in my property?"
    return provider.generate_structured(
        user_text=text,
        state=ConversationStateV1(property_context_id="test-property"),
        context=provider_context(user_text=text, language="ENGLISH", property_context_id="test-property"),
    )


def test_immediate_429_has_bounded_safe_metadata_and_no_retry(monkeypatch):
    calls = []

    def post(*_args, **kwargs):
        calls.append(kwargs)
        return _Response(429, headers={
            "Retry-After": "17",
            "X-RateLimit-Reset-Requests": "private-reset-sentinel",
            "X-Private-Header": "private-header-sentinel",
        })

    monkeypatch.setattr(httpx, "post", post)
    provider = HostedOpenAICompatibleProvider(_config(max_retries=0))
    result = _call(provider)

    assert result.status == GenerativeRuntimeStatus.LLM_RATE_LIMITED
    assert len(calls) == 1
    assert result.safe_provider_diagnostics is not None
    assert result.safe_provider_diagnostics.provider_attempt_count == 1
    assert result.safe_provider_diagnostics.rate_limit_retry_count == 0
    assert result.safe_provider_diagnostics.final_http_classification == "HTTP_429"
    assert result.safe_provider_diagnostics.retry_after_present is True
    assert result.safe_provider_diagnostics.retry_after_bucket == "5_TO_30S"
    assert result.safe_provider_diagnostics.reset_metadata_present is True
    serialized = result.model_dump_json()
    assert "private-reset-sentinel" not in serialized
    assert "private-header-sentinel" not in serialized
    assert "local-test-secret" not in serialized
    assert "Authorization" not in serialized


def test_acceptance_mode_disables_only_rate_limit_retries(monkeypatch):
    calls = []

    def post(*_args, **kwargs):
        calls.append(kwargs)
        return _Response(429, headers={"retry-after": "17"})

    monkeypatch.setattr(httpx, "post", post)
    config = GenerativeConfig(
        provider="hosted_openai_compatible",
        model="local-test-model",
        api_key=SecretStr("local-test-secret"),
        base_url="https://provider.invalid/v1",
        max_retries=2,
        acceptance_mode=True,
    )
    result = _call(HostedOpenAICompatibleProvider(config))

    assert result.status == GenerativeRuntimeStatus.LLM_RATE_LIMITED
    assert len(calls) == 1
    assert result.safe_provider_diagnostics.provider_attempt_count == 1
    assert result.safe_provider_diagnostics.rate_limit_retry_count == 0
    assert config.safe_diagnostics()["effective_rate_limit_retries"] == 0
    assert "local-test-secret" not in result.model_dump_json()


def test_429_then_success_reports_retry_count_without_failing_quality(monkeypatch):
    responses = [
        _Response(429, headers={"retry-after": "2"}),
        _Response(200, _valid_body()),
    ]
    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: responses.pop(0))
    provider = HostedOpenAICompatibleProvider(_config(max_retries=1))
    monkeypatch.setattr(provider, "_backoff", lambda _attempt: None)

    result = _call(provider)

    assert result.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert result.intent is not None and result.intent.intent == "ROOM_QUERY"
    assert result.safe_provider_diagnostics is not None
    assert result.safe_provider_diagnostics.provider_attempt_count == 2
    assert result.safe_provider_diagnostics.rate_limit_retry_count == 1
    assert result.safe_provider_diagnostics.final_http_classification == "HTTP_2XX"
    assert result.safe_provider_diagnostics.retry_after_bucket == "1_TO_5S"


def test_multiple_429s_report_attempts_and_distinguish_rate_limit_from_circuit(monkeypatch):
    calls = {"count": 0}

    def post(*_args, **_kwargs):
        calls["count"] += 1
        return _Response(429, headers={"Retry-After": "not-a-duration"})

    monkeypatch.setattr(httpx, "post", post)
    provider = HostedOpenAICompatibleProvider(_config(max_retries=2, circuit_failure_threshold=1))
    monkeypatch.setattr(provider, "_backoff", lambda _attempt: None)

    result = _call(provider)

    assert result.status == GenerativeRuntimeStatus.LLM_RATE_LIMITED
    assert calls["count"] == 3
    assert result.safe_provider_diagnostics is not None
    assert result.safe_provider_diagnostics.provider_attempt_count == 3
    assert result.safe_provider_diagnostics.rate_limit_retry_count == 2
    assert result.safe_provider_diagnostics.final_http_classification == "HTTP_429"
    assert result.safe_provider_diagnostics.retry_after_bucket == "INVALID"
    assert _call(provider).safe_error_code == "CIRCUIT_OPEN"


def test_retry_after_http_date_is_reduced_to_a_safe_bucket(monkeypatch):
    retry_after = formatdate(usegmt=True)
    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: _Response(429, headers={"Retry-After": retry_after}))
    result = _call(HostedOpenAICompatibleProvider(_config(max_retries=0)))

    assert result.safe_provider_diagnostics is not None
    assert result.safe_provider_diagnostics.retry_after_present is True
    assert result.safe_provider_diagnostics.retry_after_bucket == "UNDER_1S"
    assert retry_after not in result.model_dump_json()
