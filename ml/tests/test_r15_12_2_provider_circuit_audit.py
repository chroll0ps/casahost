from __future__ import annotations

import json
import threading
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest
from pydantic import SecretStr

from casahost_ml.generative.config import GenerativeConfig
from casahost_ml.generative.policy import provider_context
from casahost_ml.generative.providers.hosted import HostedOpenAICompatibleProvider
from casahost_ml.generative.schemas import ConversationStateV1, GenerativeRuntimeStatus


class _Response:
    def __init__(self, status_code: int, body: dict[str, object] | None = None):
        self.status_code = status_code
        self._body = body

    def json(self) -> dict[str, object]:
        if self._body is None:
            raise ValueError("no body")
        return self._body


def _valid_body() -> dict[str, object]:
    return {
        "choices": [{
            "message": {
                "content": json.dumps({
                    "intent": "PROPERTY_QUERY",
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


def _config(**overrides: object) -> GenerativeConfig:
    values: dict[str, object] = {
        "provider": "hosted_openai_compatible",
        "model": "audit-model",
        "api_key": SecretStr("test-only-key"),
        "base_url": "https://provider.invalid/v1",
        "max_retries": 0,
        "circuit_failure_threshold": 3,
        "circuit_open_seconds": 30.0,
    }
    values.update(overrides)
    return GenerativeConfig(**values)


def _call(provider: HostedOpenAICompatibleProvider):
    return provider.generate_structured(
        user_text="What rooms are available?",
        state=ConversationStateV1(property_context_id="audit-property"),
        context=provider_context(
            user_text="What rooms are available?",
            language="ENGLISH",
            property_context_id="audit-property",
        ),
    )


def test_healthy_successes_keep_circuit_closed_and_allow_next_request(monkeypatch: pytest.MonkeyPatch):
    calls = 0

    def post(*_args, **_kwargs):
        nonlocal calls
        calls += 1
        return _Response(200, _valid_body())

    monkeypatch.setattr(httpx, "post", post)
    provider = HostedOpenAICompatibleProvider(_config())

    first = _call(provider)
    second = _call(provider)

    assert first.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert second.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert calls == 2
    assert provider._failure_count == 0
    assert provider._circuit_open_until == 0.0


def test_rate_limit_opens_circuit_and_suppressed_call_is_not_new_failure(monkeypatch: pytest.MonkeyPatch):
    calls = 0

    def post(*_args, **_kwargs):
        nonlocal calls
        calls += 1
        return _Response(429)

    monkeypatch.setattr(httpx, "post", post)
    provider = HostedOpenAICompatibleProvider(_config(circuit_failure_threshold=1))

    limited = _call(provider)
    failures_after_limit = provider._failure_count
    suppressed = _call(provider)

    assert limited.status == GenerativeRuntimeStatus.LLM_RATE_LIMITED
    assert suppressed.safe_error_code == "CIRCUIT_OPEN"
    assert calls == 1
    assert provider._failure_count == failures_after_limit == 1


def test_expired_circuit_allows_one_probe_and_success_closes_it(monkeypatch: pytest.MonkeyPatch):
    clock = {"now": 100.0}
    responses = [_Response(429), _Response(200, _valid_body())]

    monkeypatch.setattr("casahost_ml.generative.providers.hosted.time.monotonic", lambda: clock["now"])
    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: responses.pop(0))
    provider = HostedOpenAICompatibleProvider(_config(circuit_failure_threshold=1, circuit_open_seconds=10.0))

    assert _call(provider).status == GenerativeRuntimeStatus.LLM_RATE_LIMITED
    clock["now"] = 111.0
    probe = _call(provider)

    assert probe.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert provider._failure_count == 0
    assert provider._circuit_open_until == 0.0


def test_failed_half_open_probe_reopens_circuit(monkeypatch: pytest.MonkeyPatch):
    clock = {"now": 100.0}
    responses = [_Response(503), _Response(503)]

    monkeypatch.setattr("casahost_ml.generative.providers.hosted.time.monotonic", lambda: clock["now"])
    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: responses.pop(0))
    provider = HostedOpenAICompatibleProvider(_config(circuit_failure_threshold=1, circuit_open_seconds=10.0))

    assert _call(provider).status == GenerativeRuntimeStatus.LLM_PROVIDER_ERROR
    clock["now"] = 111.0
    failed_probe = _call(provider)
    suppressed = _call(provider)

    assert failed_probe.status == GenerativeRuntimeStatus.LLM_PROVIDER_ERROR
    assert suppressed.safe_error_code == "CIRCUIT_OPEN"
    assert provider._failure_count == 1
    assert provider._circuit_open_until == 121.0


def test_cooldown_expiry_allows_exactly_one_concurrent_probe(monkeypatch: pytest.MonkeyPatch):
    clock = {"now": 100.0}
    probe_started = threading.Event()
    release_probe = threading.Event()
    calls = 0
    calls_lock = threading.Lock()

    def post(*_args, **_kwargs):
        nonlocal calls
        with calls_lock:
            calls += 1
            current = calls
        if current == 1:
            return _Response(429)
        probe_started.set()
        assert release_probe.wait(timeout=2.0)
        return _Response(200, _valid_body())

    monkeypatch.setattr("casahost_ml.generative.providers.hosted.time.monotonic", lambda: clock["now"])
    monkeypatch.setattr(httpx, "post", post)
    provider = HostedOpenAICompatibleProvider(_config(circuit_failure_threshold=1, circuit_open_seconds=10.0))
    assert _call(provider).status == GenerativeRuntimeStatus.LLM_RATE_LIMITED
    clock["now"] = 111.0

    with ThreadPoolExecutor(max_workers=2) as executor:
        first = executor.submit(_call, provider)
        assert probe_started.wait(timeout=2.0)
        second = executor.submit(_call, provider)
        second_result = second.result(timeout=2.0)
        release_probe.set()
        first_result = first.result(timeout=2.0)

    assert first_result.status == GenerativeRuntimeStatus.LLM_AVAILABLE
    assert second_result.safe_error_code == "CIRCUIT_OPEN"
    assert calls == 2
    assert provider._failure_count == 0
    assert provider._half_open_probe_in_flight is False


def test_historical_evaluation_rows_do_not_initialize_live_circuit(tmp_path):
    historical = tmp_path / "r15_hosted_acceptance_wave1.jsonl"
    historical.write_text('{"provider_outcome":"RATE_LIMITED"}\n', encoding="utf-8")
    provider = HostedOpenAICompatibleProvider(_config())

    assert historical.exists()
    assert provider._failure_count == 0
    assert provider._circuit_open_until == 0.0


def test_circuit_is_instance_scoped_not_shared_by_model_or_provider(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: _Response(503))
    failed = HostedOpenAICompatibleProvider(_config(circuit_failure_threshold=1, model="model-a"))
    independent = HostedOpenAICompatibleProvider(_config(circuit_failure_threshold=1, model="model-b"))

    assert _call(failed).status == GenerativeRuntimeStatus.LLM_PROVIDER_ERROR
    assert _call(failed).safe_error_code == "CIRCUIT_OPEN"
    assert _call(independent).status == GenerativeRuntimeStatus.LLM_PROVIDER_ERROR
    assert failed._failure_count == independent._failure_count == 1


def test_concurrent_failures_keep_counter_and_open_state_consistent(monkeypatch: pytest.MonkeyPatch):
    lock = threading.Lock()
    calls = 0

    def post(*_args, **_kwargs):
        nonlocal calls
        with lock:
            calls += 1
        return _Response(503)

    monkeypatch.setattr(httpx, "post", post)
    provider = HostedOpenAICompatibleProvider(_config(circuit_failure_threshold=3))
    with ThreadPoolExecutor(max_workers=6) as executor:
        results = list(executor.map(lambda _index: _call(provider), range(6)))

    assert len(results) == 6
    assert all(result.status == GenerativeRuntimeStatus.LLM_PROVIDER_ERROR for result in results)
    # Once the threshold is reached, racing callers may be locally
    # suppressed; they must not increment the counter or corrupt state.
    assert 3 <= calls <= 6
    assert provider._failure_count >= 3
    assert provider._circuit_open_until > 0.0
