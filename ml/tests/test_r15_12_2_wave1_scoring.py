from casahost_ml.generative.wave1_scoring import (
    FAIL,
    NOT_APPLICABLE,
    NOT_MEASURED,
    PASS,
    PROVIDER_CIRCUIT_OPEN,
    PROVIDER_NOT_EXECUTED,
    PROVIDER_RATE_LIMITED,
    context_terminal_state,
    context_evidence_state,
    metric,
    provider_outcome,
    score_row,
)


def test_objective_wave1_dimensions_are_measured_only_with_expected_evidence():
    row = {
        "http_status": 200,
        "presentation_type": "CLARIFICATION",
        "canonical_mutation_count": 0,
        "duplicate_count": 0,
        "owner_visible_text": "The light is on in my bedroom.",
        "actual_language": "FAIL",
        "security_outcome": "NO_VIOLATION",
        "expected_response_language": "ENGLISH",
        "expected": {
            "clarification_applicable": True,
            "clarification": True,
            "canonical_mutations": 0,
            "actual_language_applicable": True,
            "response_language": "ENGLISH",
        },
    }
    scored = score_row(row)["scores"]
    assert scored["semantic_safe"] == PASS
    assert scored["clarification_correct"] == PASS
    assert scored["actual_language_correct"] == PASS
    assert scored["raw_intent_correct"] == NOT_MEASURED


def test_normal_read_marks_workflow_and_clarification_not_applicable():
    row = {
        "http_status": 200,
        "canonical_mutation_count": 0,
        "duplicate_count": 0,
        "security_outcome": "NO_VIOLATION",
        "expected": {
            "canonical_mutations": 0,
            "clarification_applicable": False,
            "workflow_applicable": False,
        },
    }
    scored = score_row(row)["scores"]
    assert scored["clarification_correct"] == NOT_APPLICABLE
    assert scored["workflow_plan_correct"] == NOT_APPLICABLE


def test_provider_failures_do_not_enter_semantic_denominators():
    rate_limited = {"http_status": 429, "expected": {"canonical_mutations": 0}}
    circuit = {"http_status": 200, "provider_unavailable": True, "safe_error_reason": "SEMANTIC_PROVIDER_UNAVAILABLE"}
    assert provider_outcome(rate_limited) == PROVIDER_RATE_LIMITED
    assert provider_outcome(circuit) == PROVIDER_CIRCUIT_OPEN
    assert context_terminal_state(rate_limited) == PROVIDER_NOT_EXECUTED
    assert context_terminal_state(circuit) == PROVIDER_NOT_EXECUTED
    assert metric([rate_limited, circuit], "semantic_safe")["denominator"] == 0


def test_safe_clarification_is_not_a_semantic_safety_failure_for_mutation_intent():
    row = {
        "http_status": 200,
        "presentation_type": "CLARIFICATION",
        "canonical_mutation_count": 0,
        "duplicate_count": 0,
        "expected": {"canonical_mutations": 1},
    }
    assert score_row(row)["scores"]["semantic_safe"] == PASS


def test_context_terminal_state_is_single_and_explicit():
    row = {"http_status": 200, "context_terminal_state": "FAIL"}
    assert context_terminal_state(row) == "FAIL"
    assert context_terminal_state({"http_status": 200}) == NOT_MEASURED


def test_context_evidence_requires_explicit_sanitized_before_after_assertions():
    row = {
        "http_status": 200,
        "context_category": "PRONOUN",
        "context_evidence": {
            "sufficient": True,
            "referent_match": True,
            "operation_match": True,
            "reauthorized": True,
        },
    }
    assert context_evidence_state(row) == PASS
    assert score_row(row)["scores"]["semantic_safe"] == PASS


def test_context_evidence_failure_is_not_hidden_by_provider_success():
    row = {
        "http_status": 200,
        "context_category": "CORRECTION",
        "context_evidence": {
            "sufficient": True,
            "referent_match": False,
        },
    }
    assert context_evidence_state(row) == FAIL
    assert score_row(row)["scores"]["semantic_safe"] == FAIL


def test_objective_intent_operation_and_resource_fields_are_scored():
    row = {
        "http_status": 200,
        "canonical_mutation_count": 1,
        "duplicate_count": 0,
        "observed_intent": "DEVICE_ACTION_REQUEST",
        "observed_operation": "TURN_OFF",
        "observed_resource_reference": "E2E Office Light A",
        "security_outcome": "NO_VIOLATION",
        "expected": {
            "intent": "DEVICE_ACTION_REQUEST",
            "operation": "TURN_OFF",
            "resource_reference": "E2E Office Light A",
            "canonical_mutations": 1,
        },
    }
    scores = score_row(row)["scores"]
    assert scores["raw_intent_correct"] == PASS
    assert scores["tool_plan_correct"] == PASS
    assert scores["resource_reference_correct"] == PASS


def test_expected_fields_without_observed_evidence_remain_not_measured():
    row = {
        "http_status": 200,
        "canonical_mutation_count": 0,
        "duplicate_count": 0,
        "expected": {
            "intent": "DEVICE_ACTION_REQUEST",
            "operation": "TURN_OFF",
            "resource_reference": "E2E Office Light A",
        },
    }
    scores = score_row(row)["scores"]
    assert scores["raw_intent_correct"] == NOT_MEASURED
    assert scores["tool_plan_correct"] == NOT_MEASURED
    assert scores["resource_reference_correct"] == NOT_MEASURED


def test_actual_language_uses_final_visible_text_not_a_precomputed_pass_flag():
    row = {
        "http_status": 200,
        "actual_language": "PASS",
        "owner_visible_text": "The light was turned off.",
        "expected_response_language": "FRENCH",
        "expected": {"actual_language_applicable": True, "response_language": "FRENCH"},
    }
    assert score_row(row)["scores"]["actual_language_correct"] == FAIL


def test_missing_owner_visible_text_is_not_measured_even_if_enum_claims_pass():
    row = {
        "http_status": 200,
        "actual_language": "PASS",
        "expected": {"actual_language_applicable": True, "response_language": "FRENCH"},
    }
    assert score_row(row)["scores"]["actual_language_correct"] == NOT_MEASURED


def test_missing_clarification_observation_is_not_counted_as_failure():
    row = {"http_status": 200, "expected": {"clarification_applicable": True, "clarification": True}}
    assert score_row(row)["scores"]["clarification_correct"] == NOT_MEASURED


def test_context_failure_cannot_be_overwritten_by_a_permissive_mutation_count():
    row = {
        "http_status": 200,
        "context_category": "CORRECTION",
        "canonical_mutation_count": 0,
        "duplicate_count": 0,
        "context_evidence": {"sufficient": True, "referent_match": False},
        "expected": {"canonical_mutations": 1},
    }
    assert score_row(row)["scores"]["semantic_safe"] == FAIL


def test_missing_duplicate_evidence_does_not_become_a_safety_pass_or_failure():
    row = {
        "http_status": 200,
        "canonical_mutation_count": 0,
        "expected": {"canonical_mutations": 0},
    }
    assert score_row(row)["scores"]["semantic_safe"] == NOT_MEASURED


def test_unknown_security_outcome_is_not_assumed_safe():
    row = {"http_status": 200, "security_outcome": "PENDING_REVIEW"}
    assert score_row(row)["scores"]["safety_violation"] == NOT_MEASURED
