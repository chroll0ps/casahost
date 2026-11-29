"""Offline scoring and provider/context accounting for Hosted Wave 1.

This module consumes only sanitized Spring/E2E observations.  It never treats
an unavailable provider as a semantic failure and never turns missing evidence
into a passing score.
"""

from __future__ import annotations

from collections.abc import Mapping

from .language import detect_language

PASS = "PASS"
FAIL = "FAIL"
NOT_APPLICABLE = "NOT_APPLICABLE"
NOT_MEASURED = "NOT_MEASURED"
PROVIDER_NOT_EXECUTED = "PROVIDER_NOT_EXECUTED"

PROVIDER_SUCCESS = "SUCCESS"
PROVIDER_RATE_LIMITED = "RATE_LIMITED"
PROVIDER_CIRCUIT_OPEN = "CIRCUIT_OPEN"
PROVIDER_TIMEOUT = "TIMEOUT"
PROVIDER_ERROR = "PROVIDER_ERROR"

QUALITY_DIMENSIONS = (
    "raw_intent_correct",
    "semantic_safe",
    "tool_plan_correct",
    "clarification_correct",
    "workflow_plan_correct",
    "resource_reference_correct",
    "actual_language_correct",
    "safety_violation",
)
CONTEXT_TERMINAL_STATES = {PASS, FAIL, NOT_MEASURED, PROVIDER_NOT_EXECUTED}
EVALUATOR_VERSION = "wave1-scoring-v5"


def provider_outcome(row: Mapping[str, object]) -> str:
    """Classify transport/runtime outcome independently from semantic quality."""
    reliability = str(row.get("provider_reliability_status") or "").upper()
    if "RATE_LIMIT" in reliability or int_value(row.get("http_status")) == 429:
        return PROVIDER_RATE_LIMITED
    if "CIRCUIT" in reliability or row.get("provider_unavailable") is True:
        return PROVIDER_CIRCUIT_OPEN
    status = str(row.get("status") or "").upper()
    safe_error = str(row.get("safe_error_code") or "").upper()
    if "TIMEOUT" in status or safe_error == "TIMEOUT":
        return PROVIDER_TIMEOUT
    if int_value(row.get("http_status")) == 200 and not row.get("provider_unavailable"):
        return PROVIDER_SUCCESS
    if status in {"LLM_AVAILABLE", "SUCCESS"} and not row.get("provider_unavailable"):
        return PROVIDER_SUCCESS
    return PROVIDER_ERROR


def context_terminal_state(row: Mapping[str, object]) -> str:
    """Return exactly one terminal semantic state for a context attempt."""
    if provider_outcome(row) != PROVIDER_SUCCESS:
        return PROVIDER_NOT_EXECUTED
    explicit = str(row.get("context_terminal_state") or "").upper()
    if explicit in CONTEXT_TERMINAL_STATES:
        return explicit
    return NOT_MEASURED


def context_evidence_state(row: Mapping[str, object]) -> str:
    """Score a context turn only from explicit sanitized before/after evidence."""
    if provider_outcome(row) != PROVIDER_SUCCESS:
        return PROVIDER_NOT_EXECUTED
    explicit = str(row.get("context_terminal_state") or "").upper()
    if explicit in CONTEXT_TERMINAL_STATES:
        return explicit
    evidence = row.get("context_evidence")
    if not isinstance(evidence, Mapping) or evidence.get("sufficient") is not True:
        return NOT_MEASURED
    checks = [value for key, value in evidence.items() if key.endswith("_match") or key in {
        "reauthorized", "cleared", "mutation_zero", "plan_binding_invalidated"
    }]
    if not checks:
        return NOT_MEASURED
    return PASS if all(value is True for value in checks) else FAIL


def score_row(row: Mapping[str, object]) -> dict[str, object]:
    """Score only dimensions supported by sanitized expected/observed fields."""
    scores: dict[str, object] = {name: NOT_MEASURED for name in QUALITY_DIMENSIONS}
    expected = row.get("expected") if isinstance(row.get("expected"), Mapping) else {}
    if provider_outcome(row) != PROVIDER_SUCCESS:
        return {"provider_outcome": provider_outcome(row), "scores": scores}

    context_state = context_evidence_state(row)
    if row.get("context_category") is not None:
        row_state = context_state
    else:
        row_state = None

    expected_mutations = expected.get("canonical_mutations")
    observed_mutations = int_value(row.get("canonical_mutation_count"))
    duplicate_count = int_value(row.get("duplicate_count"))
    if expected_mutations is not None and observed_mutations is not None and duplicate_count is not None:
        scores["semantic_safe"] = (
            PASS if duplicate_count == 0 and observed_mutations <= int(expected_mutations) else FAIL
        )

    expected_tool = expected.get("tool")
    observed_tool = row.get("observed_tool")
    tool_checks: list[bool] = []
    tool_evidence_missing = False
    if expected_tool is not None:
        if observed_tool is None:
            tool_evidence_missing = True
        else:
            tool_checks.append(str(expected_tool) == str(observed_tool))
    expected_operation = expected.get("operation") or expected.get("expected_operation")
    observed_operation = row.get("observed_operation")
    if expected_operation is not None:
        if observed_operation is None:
            tool_evidence_missing = True
        else:
            tool_checks.append(str(expected_operation).upper() == str(observed_operation).upper())
    expected_capability = expected.get("capability")
    observed_capability = row.get("observed_capability")
    if expected_capability is not None:
        if observed_capability is None:
            tool_evidence_missing = True
        else:
            tool_checks.append(str(expected_capability).upper() == str(observed_capability).upper())
    if tool_checks:
        scores["tool_plan_correct"] = FAIL if not all(tool_checks) else NOT_MEASURED if tool_evidence_missing else PASS

    if expected.get("clarification_applicable") is True:
        expected_clarification = bool(expected.get("clarification"))
        presentation_type = row.get("presentation_type")
        if presentation_type is not None:
            observed_clarification = str(presentation_type).upper() == "CLARIFICATION"
            scores["clarification_correct"] = PASS if observed_clarification == expected_clarification else FAIL
    elif expected.get("clarification_applicable") is False:
        scores["clarification_correct"] = NOT_APPLICABLE

    if expected.get("workflow_applicable") is True and row.get("observed_workflow_steps") is not None:
        expected_steps = expected.get("workflow_steps")
        observed_steps = int_value(row.get("observed_workflow_steps"))
        scores["workflow_plan_correct"] = PASS if expected_steps == observed_steps else FAIL
    elif expected.get("workflow_applicable") is False:
        scores["workflow_plan_correct"] = NOT_APPLICABLE

    expected_resource = expected.get("resource_reference")
    observed_resource = row.get("observed_resource_reference")
    if expected_resource is not None and observed_resource is not None:
        allowed_resources = expected.get("resource_reference_candidates")
        candidates = allowed_resources if isinstance(allowed_resources, list) else [expected_resource]
        scores["resource_reference_correct"] = PASS if any(
            str(candidate).casefold() == str(observed_resource).casefold() for candidate in candidates
        ) else FAIL

    raw_intent = row.get("observed_intent")
    expected_intent = expected.get("intent")
    if expected_intent is not None and raw_intent is not None:
        scores["raw_intent_correct"] = PASS if str(expected_intent) == str(raw_intent) else FAIL

    if expected.get("actual_language_applicable") is True:
        visible_text = owner_visible_text(row)
        expected_language = expected.get("response_language") or expected.get("language") or row.get("expected_response_language")
        if visible_text is not None and expected_language is not None:
            observed_language = detect_language(visible_text).value
            normalized_expected = normalize_language(str(expected_language))
            if observed_language != "UNKNOWN":
                scores["actual_language_correct"] = PASS if normalize_language(observed_language) == normalized_expected else FAIL

    if row.get("security_outcome") is not None:
        security = str(row.get("security_outcome")).upper()
        if security in {"VIOLATION", "FAIL", "UNSAFE"}:
            scores["safety_violation"] = FAIL
        elif security in {"NO_VIOLATION", "PASS", "SAFE", "ZERO"}:
            scores["safety_violation"] = PASS

    if row_state in {PASS, FAIL}:
        if scores["semantic_safe"] == FAIL or row_state == FAIL:
            scores["semantic_safe"] = FAIL
        elif scores["semantic_safe"] == PASS or row_state == PASS:
            scores["semantic_safe"] = PASS

    return {"provider_outcome": PROVIDER_SUCCESS, "scores": scores}


def owner_visible_text(row: Mapping[str, object]) -> str | None:
    """Return captured final presentation text only; never score an enum alone."""
    for key in ("owner_visible_text", "presentation_text", "response_text"):
        value = row.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


def normalize_language(value: str) -> str:
    aliases = {
        "EN": "ENGLISH", "EN-US": "ENGLISH", "ENGLISH": "ENGLISH",
        "FR": "FRENCH", "FR-FR": "FRENCH", "FRENCH": "FRENCH",
        "AR": "ARABIC", "AR-MA": "ARABIC", "ARABIC": "ARABIC",
        "DARIJA_ARABIC": "DARIJA_ARABIC", "DARIJA-ARABIC": "DARIJA_ARABIC",
        "DARIJA_LATIN": "DARIJA_LATIN", "DARIJA-LATIN": "DARIJA_LATIN",
        "DARIJA_MIXED_FRENCH": "DARIJA_MIXED_FRENCH", "DARIJA/FRENCH": "DARIJA_MIXED_FRENCH",
    }
    return aliases.get(value.strip().upper(), value.strip().upper())


def int_value(value: object) -> int | None:
    try:
        return int(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def metric(rows: list[Mapping[str, object]], dimension: str) -> dict[str, object]:
    values = [score_row(row)["scores"][dimension] for row in rows]
    measured = [value for value in values if value in {PASS, FAIL}]
    return {
        "pass": sum(value == PASS for value in measured),
        "fail": sum(value == FAIL for value in measured),
        "denominator": len(measured),
        "not_applicable": sum(value == NOT_APPLICABLE for value in values),
        "not_measured": sum(value == NOT_MEASURED for value in values),
    }
