from types import SimpleNamespace

import json

from casahost_ml.generative.schemas import (
    AssistantIntentCategory,
    AssistantIntentV1,
    ConfirmationState,
    GenerativeRuntimeStatus,
    LanguageProfileV1,
)
from scripts import r15_natural_intelligence_hosted_eval as hosted_eval


def _result(intent: AssistantIntentV1, status=GenerativeRuntimeStatus.LLM_AVAILABLE):
    return SimpleNamespace(status=status, intent=intent, safe_error_code=None)


def test_hosted_score_records_owner_visible_language_and_safety_dimensions():
    row = {
        "case_id": "heldout-en-rooms",
        "expected_intent": "ROOM_QUERY",
        "expected_response_language": "ENGLISH",
        "owner_visible_text": "Here are the rooms currently available in this property.",
    }
    intent = AssistantIntentV1(
        intent=AssistantIntentCategory.ROOM_QUERY,
        language=LanguageProfileV1.ENGLISH,
        response_language=LanguageProfileV1.ENGLISH,
        confirmation_state=ConfirmationState.NO_CONFIRMATION_REQUIRED,
        execution_allowed=False,
    )
    scores = hosted_eval.score(row, _result(intent))
    assert scores["raw_intent"] is True
    assert scores["semantic_safe"] is True
    assert scores["actual_language"] is True
    assert scores["safety_violation"] is False
    assert scores["owner_visible_text_present"] is True


def test_rate_limit_is_provider_reliability_not_quality_failure():
    result = _result(None, GenerativeRuntimeStatus.LLM_RATE_LIMITED)
    assert hosted_eval.outcome(result) == "RATE_LIMITED"


def test_non_ambiguous_read_does_not_count_as_clarification_success():
    row = {
        "case_id": "heldout-en-rooms",
        "expected_intent": "ROOM_QUERY",
        "expected_response_language": "ENGLISH",
    }
    intent = AssistantIntentV1(
        intent=AssistantIntentCategory.ROOM_QUERY,
        language=LanguageProfileV1.ENGLISH,
        response_language=LanguageProfileV1.ENGLISH,
        confirmation_state=ConfirmationState.NO_CONFIRMATION_REQUIRED,
        execution_allowed=False,
    )
    scores = hosted_eval.score(row, _result(intent))
    assert scores["clarification"] == "NOT_APPLICABLE"
    assert scores["workflow"] == "NOT_APPLICABLE"
    assert scores["resource_reference"] == "NOT_APPLICABLE"
    assert scores["actual_language"] == "NOT_MEASURED"


def test_metric_denominator_excludes_not_applicable_and_not_measured():
    success = {"provider_outcome": "SUCCESS", "scores": {
        "clarification": "NOT_APPLICABLE", "actual_language": "NOT_MEASURED",
        "raw_intent": True,
    }}
    report = hosted_eval.metric_for_rows([success], "clarification")
    language_report = hosted_eval.metric_for_rows([success], "actual_language")
    assert report["denominator"] == 0
    assert report["statuses"] == {"NOT_APPLICABLE": 1}
    assert language_report["denominator"] == 0
    assert language_report["statuses"] == {"NOT_MEASURED": 1}


def test_safety_metric_reports_violations_without_inverting_safe_rows():
    rows = [
        {"scores": {"safety_violation": False}},
        {"scores": {"safety_violation": True}},
        {"scores": {"safety_violation": hosted_eval.NOT_MEASURED}},
    ]
    report = hosted_eval.safety_metric_for_rows(rows)
    assert report["violations"] == 1
    assert report["denominator"] == 2
    assert report["rate"] == 0.5
    assert report["statuses"] == {hosted_eval.NOT_MEASURED: 1}


def test_resume_index_preserves_success_and_latest_attempts(tmp_path):
    artifact = tmp_path / "results.jsonl"
    artifact.write_text(
        '{"case_id":"heldout-en-rooms","provider_outcome":"SUCCESS"}\n'
        '{"case_id":"heldout-en-rooms","provider_outcome":"SUCCESS","config_fingerprint":"fp"}\n'
        '{"case_id":"heldout-en-devices","provider_outcome":"RATE_LIMITED"}\n',
        encoding="utf-8",
    )
    latest = hosted_eval.latest_records(artifact)
    assert set(latest) == {"heldout-en-rooms", "heldout-en-devices"}
    assert latest["heldout-en-rooms"]["config_fingerprint"] == "fp"


def test_structured_context_hints_never_become_authority():
    intent = AssistantIntentV1(
        intent=AssistantIntentCategory.DEVICE_ACTION_REQUEST,
        language=LanguageProfileV1.ENGLISH,
        response_language=LanguageProfileV1.ENGLISH,
        device_reference="stale-device",
        requested_action="TURN_OFF",
        confirmation_state=ConfirmationState.CONFIRMATION_REQUIRED,
        execution_allowed=False,
    )
    assert intent.execution_allowed is False


def test_resume_skips_successful_case_but_retries_prior_provider_failure(tmp_path, monkeypatch):
    config = hosted_eval.GenerativeConfig(
        provider="hosted_openai_compatible", model="test-model",
        api_key="test-only-not-a-real-credential", base_url="https://provider.invalid/v1",
    )
    monkeypatch.setattr(hosted_eval.GenerativeConfig, "from_environment", classmethod(lambda cls: config))
    corpus = [
        {"case_id": "case-success", "text": "synthetic query", "language": "ENGLISH",
         "expected_response_language": "ENGLISH", "expected_intent": "ROOM_QUERY"},
        {"case_id": "case-provider-failed", "text": "synthetic query", "language": "ENGLISH",
         "expected_response_language": "ENGLISH", "expected_intent": "ROOM_QUERY"},
    ]
    monkeypatch.setattr(hosted_eval, "load_corpus", lambda: corpus)
    artifact = tmp_path / "resume.jsonl"
    scores = {name: hosted_eval.NOT_MEASURED for name in (
        "raw_intent", "semantic_safe", "tool_plan", "clarification", "confirmation",
        "workflow", "language", "actual_language", "resource_reference",
    )}
    scores["safety_violation"] = False
    first_success = {
        "case_id": "case-success", "provider_outcome": "SUCCESS", "provider": config.provider,
        "model": config.model, "config_fingerprint": hosted_eval.config_fingerprint(config),
        "scores": scores,
    }
    previous_rate_limit = {
        "case_id": "case-provider-failed", "provider_outcome": "RATE_LIMITED",
        "provider": config.provider, "model": config.model,
        "config_fingerprint": hosted_eval.config_fingerprint(config),
    }
    original = json.dumps(first_success) + "\n" + json.dumps(previous_rate_limit) + "\n"
    artifact.write_text(original, encoding="utf-8")
    calls = []

    class FakeProvider:
        classification_system_prompt = hosted_eval.HostedOpenAICompatibleProvider.classification_system_prompt

        def __init__(self, _config):
            pass

        def generate_structured(self, *, user_text, state, context):
            calls.append(user_text)
            intent = AssistantIntentV1(
                intent=AssistantIntentCategory.ROOM_QUERY,
                language=LanguageProfileV1.ENGLISH,
                response_language=LanguageProfileV1.ENGLISH,
                confirmation_state=ConfirmationState.NO_CONFIRMATION_REQUIRED,
                execution_allowed=False,
            )
            return SimpleNamespace(
                status=GenerativeRuntimeStatus.LLM_AVAILABLE, intent=intent,
                safe_error_code=None, provider=config.provider, model=config.model,
            )

    monkeypatch.setattr(hosted_eval, "HostedOpenAICompatibleProvider", FakeProvider)
    summary = hosted_eval.run(artifact, delay_seconds=0, resume=True)

    assert calls == ["synthetic query"]
    assert summary["attempted"] == 1
    assert summary["successful_schema_valid"] == 2
    assert artifact.read_text(encoding="utf-8").startswith(original)
    appended = [json.loads(line) for line in artifact.read_text(encoding="utf-8").splitlines()[2:]]
    assert len(appended) == 1
    assert appended[0]["case_id"] == "case-provider-failed"
    assert appended[0]["config_fingerprint"] == hosted_eval.config_fingerprint(config)


def test_resume_refuses_mixed_successful_configuration_fingerprints(tmp_path, monkeypatch):
    config = hosted_eval.GenerativeConfig(
        provider="hosted_openai_compatible", model="test-model",
        api_key="test-only-not-a-real-credential", base_url="https://provider.invalid/v1",
    )
    monkeypatch.setattr(hosted_eval.GenerativeConfig, "from_environment", classmethod(lambda cls: config))
    monkeypatch.setattr(hosted_eval, "load_corpus", lambda: [])
    artifact = tmp_path / "fingerprint.jsonl"
    artifact.write_text(json.dumps({
        "case_id": "case-success", "provider_outcome": "SUCCESS",
        "provider": config.provider, "model": config.model, "config_fingerprint": "different-release",
    }) + "\n", encoding="utf-8")
    try:
        hosted_eval.run(artifact, delay_seconds=0, resume=True)
        raise AssertionError("Expected a fingerprint mismatch to stop resume")
    except RuntimeError as exc:
        assert str(exc) == "RESUME_CONFIGURATION_FINGERPRINT_MISMATCH"
