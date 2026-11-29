from __future__ import annotations

from prometheus_client import CollectorRegistry, Counter, Gauge, Histogram, generate_latest


REGISTRY = CollectorRegistry(auto_describe=True)
# R15.9 authorization counters are kept in a dedicated collector so the
# legacy ML `/metrics` payload remains compatible with its established
# privacy assertions.  Spring exposes the authoritative production
# authorization metrics; this registry is available to internal diagnostics.
AUTHORIZATION_REGISTRY = CollectorRegistry(auto_describe=True)
HTTP_REQUESTS = Counter("ml_http_requests_total", "HTTP requests", ["method", "route", "status"], registry=REGISTRY)
HTTP_DURATION = Histogram("ml_http_request_duration_seconds", "HTTP request duration", ["method", "route"], registry=REGISTRY)
PREDICTIONS = Counter("ml_predictions_total", "Next-action inference calls", ["decision"], registry=REGISTRY)
ABSTENTIONS = Counter("ml_prediction_abstentions_total", "Prediction abstentions", ["reason"], registry=REGISTRY)
RECOMMENDATIONS = Counter("ml_recommendation_requests_total", "Recommendation calls", ["status"], registry=REGISTRY)
DECISIONS = Counter("ml_decisions_total", "Policy decision calls", ["decision"], registry=REGISTRY)
MODEL_LOADS = Counter("ml_model_load_total", "Model loads", ["family", "result"], registry=REGISTRY)
MODEL_LOAD_DURATION = Histogram("ml_model_load_duration_seconds", "Model load duration", ["family"], registry=REGISTRY)
CACHE_HITS = Counter("ml_model_cache_hits_total", "Model cache hits", ["family"], registry=REGISTRY)
CACHE_MISSES = Counter("ml_model_cache_misses_total", "Model cache misses", ["family"], registry=REGISTRY)
INFERENCE_ERRORS = Counter("ml_inference_errors_total", "Inference errors", ["code"], registry=REGISTRY)
INFERENCE_DURATION = Histogram("ml_inference_duration_seconds", "Inference duration", ["operation"], registry=REGISTRY)
SERVICE_AUTH_FAILURES = Counter("ml_service_auth_failures_total", "Internal service authentication failures", registry=REGISTRY)
ARTIFACT_VALIDATION_FAILURES = Counter("ml_artifact_validation_failures_total", "Model artifact validation failures", ["family"], registry=REGISTRY)
PROPERTY_SCOPE_FAILURES = Counter("ml_property_scope_failures_total", "Property scope validation failures", registry=REGISTRY)

# Aggregate R10/R11/R12 platform signals.  These metrics are observational;
# they never mutate domain state or trigger lifecycle changes.
SHADOW_PREDICTIONS = Counter("ml_shadow_predictions_total", "Shadow predictions", ["result"], registry=REGISTRY)
SHADOW_ABSTENTIONS = Counter("ml_shadow_abstentions_total", "Shadow abstentions", ["reason"], registry=REGISTRY)
SHADOW_RECONCILIATIONS = Counter("ml_shadow_reconciliations_total", "Shadow reconciliations", ["result"], registry=REGISTRY)
SHADOW_MATCHES = Counter("ml_shadow_matches_total", "Shadow matches", registry=REGISTRY)
SHADOW_MISMATCHES = Counter("ml_shadow_mismatches_total", "Shadow mismatches", registry=REGISTRY)
SHADOW_FALSE_CONFIDENT = Counter("ml_shadow_false_confident_total", "Shadow false confident outcomes", registry=REGISTRY)
SHADOW_UNRESOLVED = Counter("ml_shadow_unresolved_total", "Shadow unresolved outcomes", registry=REGISTRY)
SHADOW_INFERENCE_ERRORS = Counter("ml_shadow_inference_errors_total", "Shadow inference errors", registry=REGISTRY)
SHADOW_QUALIFICATION_STATUS = Gauge("ml_shadow_qualification_status", "Shadow qualification evidence status", ["status"], registry=REGISTRY)

FEEDBACK_EVENTS = Counter("feedback_events_total", "Recommendation feedback events", ["event_type"], registry=REGISTRY)
FEEDBACK_LABELS = Counter("feedback_labels_total", "Recommendation feedback labels", ["label"], registry=REGISTRY)
FEEDBACK_SNAPSHOT_BUILDS = Counter("feedback_snapshot_build_total", "Feedback snapshot builds", ["result"], registry=REGISTRY)
FEEDBACK_SNAPSHOT_FAILURES = Counter("feedback_snapshot_failures_total", "Feedback snapshot build failures", registry=REGISTRY)

RETRAINING_FLOW_RUNS = Counter("ml_retraining_flow_runs_total", "R12 retraining flow runs", ["result"], registry=REGISTRY)
RETRAINING_SKIPPED = Counter("ml_retraining_skipped_total", "R12 skipped runs", ["reason"], registry=REGISTRY)
TRAINING_ATTEMPTS = Counter("ml_training_attempts_total", "R12 training attempts", ["model_family", "trigger_type"], registry=REGISTRY)
TRAINING_SUCCESS = Counter("ml_training_success_total", "R12 successful training attempts", ["model_family"], registry=REGISTRY)
TRAINING_FAILURES = Counter("ml_training_failures_total", "R12 training failures", ["model_family", "result"], registry=REGISTRY)
VALIDATION_FAILURES = Counter("ml_validation_failures_total", "R12 validation failures", ["model_family"], registry=REGISTRY)
CANDIDATES_REGISTERED = Counter("ml_candidates_registered_total", "R12 candidates registered", ["model_family"], registry=REGISTRY)
SHADOW_HANDOFFS = Counter("ml_shadow_handoffs_total", "R12 shadow handoffs", ["model_family"], registry=REGISTRY)
RETRAINING_LOCK_CONTENTION = Counter("ml_retraining_lock_contention_total", "R12 lock contention", ["model_family"], registry=REGISTRY)
RETRAINING_DURATION = Histogram("ml_retraining_duration_seconds", "R12 flow duration", ["model_family"], registry=REGISTRY)
MODEL_LIFECYCLE_STATUS = Gauge("model_component_status", "Current lifecycle status by model family", ["model_family", "status"], registry=REGISTRY)
READINESS_STATUS = Gauge("model_data_readiness_status", "Data readiness status by bounded component", ["component", "status"], registry=REGISTRY)
DRIFT_STATUS = Gauge("ml_drift_status", "Evidently drift status by bounded state", ["status"], registry=REGISTRY)

# R15 generative foundation metrics intentionally use only bounded labels.
# Conversation text, property IDs and request/correlation IDs never become
# Prometheus dimensions.
LLM_REQUESTS = Counter("llm_requests_total", "Generative provider requests", ["provider", "status"], registry=REGISTRY)
LLM_REQUEST_DURATION = Histogram("llm_request_duration_seconds", "Generative provider latency", ["provider"], registry=REGISTRY)
LLM_INPUT_TOKENS = Counter("llm_input_tokens_total", "Provider-reported input tokens", ["provider"], registry=REGISTRY)
LLM_OUTPUT_TOKENS = Counter("llm_output_tokens_total", "Provider-reported output tokens", ["provider"], registry=REGISTRY)
LLM_TOTAL_TOKENS = Counter("llm_total_tokens_total", "Provider-reported total tokens", ["provider"], registry=REGISTRY)
LLM_PROVIDER_ERRORS = Counter("llm_provider_errors_total", "Generative provider errors", ["provider", "status"], registry=REGISTRY)
LLM_RATE_LIMITS = Counter("llm_rate_limits_total", "Generative provider rate limits", ["provider"], registry=REGISTRY)
LLM_STRUCTURED_OUTPUT_FAILURES = Counter("llm_structured_output_failures_total", "Invalid structured provider outputs", ["provider"], registry=REGISTRY)
ASSISTANT_INTENTS = Counter("assistant_intents_total", "Structured assistant intents", ["intent"], registry=REGISTRY)
ASSISTANT_CLARIFICATIONS = Counter("assistant_clarifications_total", "Assistant clarification requests", registry=REGISTRY)
ASSISTANT_CONFIRMATIONS = Counter("assistant_confirmation_required_total", "Assistant confirmation proposals", registry=REGISTRY)
ASSISTANT_TOOL_CALLS = Counter("assistant_tool_calls_total", "Read-only assistant tool calls", ["tool_name", "outcome"], registry=REGISTRY)
ASSISTANT_TOOL_FAILURES = Counter("assistant_tool_failures_total", "Assistant tool failures", ["tool_name", "outcome"], registry=REGISTRY)
ASSISTANT_TOOL_LATENCY = Histogram("assistant_tool_latency_seconds", "Assistant tool latency", ["tool_name"], registry=REGISTRY)
ASSISTANT_TOOL_AMBIGUITY = Counter("assistant_tool_ambiguity_total", "Ambiguous assistant tool resolutions", ["tool_name"], registry=REGISTRY)
ASSISTANT_TOOL_NOT_FOUND = Counter("assistant_tool_not_found_total", "Missing assistant tool entities", ["tool_name"], registry=REGISTRY)
ASSISTANT_CONTEXT_EXPIRED = Counter("assistant_context_expired_total", "Expired assistant contexts", registry=REGISTRY)
ASSISTANT_CONVERSATION_TURNS = Counter("assistant_conversation_turns_total", "Bounded conversational turns", ["outcome"], registry=REGISTRY)
ASSISTANT_GROUNDED_ANSWERS = Counter("assistant_grounded_answers_total", "Answers backed by a successful Spring tool result", ["tool_name"], registry=REGISTRY)
ASSISTANT_SAFE_ERRORS = Counter("assistant_safe_errors_total", "Safe conversational errors", ["reason"], registry=REGISTRY)
ASSISTANT_HOME_STATE_HALLUCINATIONS = Counter("assistant_home_state_hallucinations_total", "Detected unsupported home-state assertions", registry=REGISTRY)
ASSISTANT_ACTION_REQUESTS_BLOCKED = Counter("assistant_action_requests_blocked_total", "Action requests held for a later phase", ["intent"], registry=REGISTRY)
ASSISTANT_ACTION_PROPOSALS = Counter("assistant_device_action_proposals_total", "Typed device action proposals", ["action", "policy"], registry=REGISTRY)
ASSISTANT_ACTION_CONFIRMATIONS = Counter("assistant_device_action_confirmations_total", "Device action confirmations", registry=REGISTRY)
ASSISTANT_ACTION_CANCELLATIONS = Counter("assistant_device_action_cancellations_total", "Device action cancellations", registry=REGISTRY)
ASSISTANT_ACTION_EXECUTIONS = Counter("assistant_device_action_executions_total", "Authoritative device action outcomes", ["result"], registry=REGISTRY)
ASSISTANT_ACTION_FAILURES = Counter("assistant_device_action_failures_total", "Device action failures", ["result"], registry=REGISTRY)
ASSISTANT_ACTION_BLOCKED = Counter("assistant_device_action_blocked_total", "Blocked device actions", ["reason"], registry=REGISTRY)
ASSISTANT_ACTION_IDEMPOTENT_REPLAYS = Counter("assistant_device_action_idempotent_replays_total", "Idempotent action replays", registry=REGISTRY)
ASSISTANT_EXPLANATION_REQUESTS = Counter("assistant_explanation_requests_total", "Grounded recommendation explanation requests", ["outcome"], registry=REGISTRY)
ASSISTANT_EXPLANATION_UNAVAILABLE = Counter("assistant_explanation_unavailable_total", "Recommendation explanations unavailable", ["reason"], registry=REGISTRY)
ASSISTANT_EXPLANATION_GROUNDING_FAILURES = Counter("assistant_explanation_grounding_failures_total", "Explanation evidence validation failures", registry=REGISTRY)
ASSISTANT_EXPLANATION_HALLUCINATIONS = Counter("assistant_explanation_hallucinations_total", "Detected unsupported explanation claims", registry=REGISTRY)
ASSISTANT_EXPLANATION_FALLBACKS = Counter("assistant_explanation_fallback_total", "Deterministic explanation fallbacks", ["language"], registry=REGISTRY)

# R15.6 conversational creation metrics. Labels are bounded and never contain
# owner/property/device/conversation identifiers.
ASSISTANT_SCHEDULE_PROPOSALS = Counter("assistant_schedule_proposals_total", "Schedule proposals", ["outcome"], registry=REGISTRY)
ASSISTANT_SCHEDULE_CREATIONS = Counter("assistant_schedule_creations_total", "Schedule creations", ["outcome"], registry=REGISTRY)
ASSISTANT_SCHEDULE_CREATION_FAILURES = Counter("assistant_schedule_creation_failures_total", "Schedule creation failures", ["reason"], registry=REGISTRY)
ASSISTANT_SCENE_PROPOSALS = Counter("assistant_scene_proposals_total", "Scene proposals", ["outcome"], registry=REGISTRY)
ASSISTANT_SCENE_CREATIONS = Counter("assistant_scene_creations_total", "Scene creations", ["outcome"], registry=REGISTRY)
ASSISTANT_SCENE_CREATION_FAILURES = Counter("assistant_scene_creation_failures_total", "Scene creation failures", ["reason"], registry=REGISTRY)
ASSISTANT_CREATION_CLARIFICATIONS = Counter("assistant_creation_clarifications_total", "Creation clarifications", ["kind"], registry=REGISTRY)
ASSISTANT_CREATION_IDEMPOTENT_REPLAYS = Counter("assistant_creation_idempotent_replays_total", "Creation idempotent replays", ["kind"], registry=REGISTRY)

# R15.7 bounded workflow metrics.  Only workflow type/outcome/status are
# intentionally bounded labels; owner, property, device and workflow IDs
# stay in traces/audit rather than Prometheus dimensions.
ASSISTANT_WORKFLOW_PLANS = Counter("assistant_workflow_plans_total", "Workflow plans created", ["workflow_type", "outcome"], registry=REGISTRY)
ASSISTANT_WORKFLOWS_CONFIRMED = Counter("assistant_workflows_confirmed_total", "Confirmed workflows", ["workflow_type"], registry=REGISTRY)
ASSISTANT_WORKFLOWS_COMPLETED = Counter("assistant_workflows_completed_total", "Completed workflows", ["workflow_type"], registry=REGISTRY)
ASSISTANT_WORKFLOWS_PARTIALLY_COMPLETED = Counter("assistant_workflows_partially_completed_total", "Partially completed workflows", ["workflow_type"], registry=REGISTRY)
ASSISTANT_WORKFLOWS_FAILED = Counter("assistant_workflows_failed_total", "Failed workflows", ["workflow_type", "reason"], registry=REGISTRY)
ASSISTANT_WORKFLOW_STEPS = Counter("assistant_workflow_steps_total", "Workflow steps", ["step_type", "outcome"], registry=REGISTRY)
ASSISTANT_WORKFLOW_STEP_FAILURES = Counter("assistant_workflow_step_failures_total", "Workflow step failures", ["step_type", "reason"], registry=REGISTRY)
ASSISTANT_WORKFLOW_REPLAYS_BLOCKED = Counter("assistant_workflow_replays_blocked_total", "Blocked workflow replays", registry=REGISTRY)
ASSISTANT_WORKFLOW_CLARIFICATIONS = Counter("assistant_workflow_clarifications_total", "Workflow clarifications", ["workflow_type"], registry=REGISTRY)

# R15.8 semantic/context signals.  Dimensions are fixed vocabularies only;
# no owner, property, device, conversation or raw text is ever a label.
ASSISTANT_SEMANTIC_RESOLUTIONS = Counter("assistant_semantic_resolutions_total", "Semantic resolutions", ["entity_type", "status", "basis"], registry=REGISTRY)
ASSISTANT_SEMANTIC_AMBIGUOUS = Counter("assistant_semantic_ambiguous_total", "Ambiguous semantic resolutions", ["entity_type"], registry=REGISTRY)
ASSISTANT_SEMANTIC_NOT_FOUND = Counter("assistant_semantic_not_found_total", "Semantic entities not found", ["entity_type"], registry=REGISTRY)
ASSISTANT_CONTEXTUAL_RESOLUTIONS = Counter("assistant_contextual_resolution_total", "Contextual semantic resolutions", ["basis"], registry=REGISTRY)
ASSISTANT_CONTEXT_EXPIRED_REFERENCES = Counter("assistant_context_expired_references_total", "Expired semantic references", registry=REGISTRY)
ASSISTANT_CONTEXT_RESETS = Counter("assistant_context_resets_total", "Semantic context resets", registry=REGISTRY)
ASSISTANT_SEMANTIC_CORRECTIONS = Counter("assistant_semantic_corrections_total", "Owner semantic corrections", registry=REGISTRY)

# R15.9 identity/authorization/confirmation signals.  Labels are bounded
# policy vocabulary only; account, property, device and conversation IDs are
# deliberately excluded.
ASSISTANT_AUTHORIZATION_CHECKS = Counter("assistant_authorization_checks_total", "Assistant authorization checks", ["capability", "outcome"], registry=AUTHORIZATION_REGISTRY)
ASSISTANT_AUTHORIZATION_DENIALS = Counter("assistant_authorization_denials_total", "Assistant authorization denials", ["category"], registry=AUTHORIZATION_REGISTRY)
ASSISTANT_CONFIRMATIONS_REQUIRED = Counter("assistant_confirmations_required_total", "Assistant confirmations required", registry=AUTHORIZATION_REGISTRY)
ASSISTANT_CONFIRMATIONS_SUCCESS = Counter("assistant_confirmations_success_total", "Assistant confirmations accepted", registry=AUTHORIZATION_REGISTRY)
ASSISTANT_CONFIRMATIONS_CANCELLED = Counter("assistant_confirmations_cancelled_total", "Assistant confirmations cancelled", registry=AUTHORIZATION_REGISTRY)
ASSISTANT_CONFIRMATIONS_EXPIRED = Counter("assistant_confirmations_expired_total", "Assistant confirmations expired", registry=AUTHORIZATION_REGISTRY)
ASSISTANT_BLOCKED_HIGH_RISK_ACTIONS = Counter("assistant_blocked_high_risk_actions_total", "High-risk assistant actions blocked", registry=AUTHORIZATION_REGISTRY)
ASSISTANT_ROLE_SPOOF_ATTEMPTS = Counter("assistant_role_spoof_attempts_total", "Role or presence spoofing attempts", registry=AUTHORIZATION_REGISTRY)

# Keep lifecycle/readiness gauges one-hot per component.  Without explicitly
# clearing the previous state, a model that moves from TRAINED to VALIDATED
# would appear to be in both states indefinitely.
_LIFECYCLE_STATES = (
    "DATA_NOT_READY", "TRAINING", "TRAINED", "FAILED_TRAINING",
    "FAILED_VALIDATION", "VALIDATED", "SHADOW", "QUALIFIED", "REJECTED",
    "RETIRED", "ACTIVE",
)
_READINESS_STATES = ("NOT_READY", "AVAILABLE")
_DRIFT_STATES = ("NO_SIGNAL", "INSUFFICIENT_DATA", "STABLE", "POTENTIAL_DRIFT", "SIGNIFICANT_DRIFT")


def prometheus_payload() -> bytes:
    return generate_latest(REGISTRY)


def authorization_prometheus_payload() -> bytes:
    """Internal diagnostics payload for R15.9 authorization counters.

    It is intentionally not mounted on the Owner-facing ML metrics route;
    Spring's protected actuator surface is the production authorization
    metrics endpoint.
    """
    return generate_latest(AUTHORIZATION_REGISTRY)


def metric_label_names() -> dict[str, tuple[str, ...]]:
    """Return the metric label contract for cardinality tests and audits."""
    contract: dict[str, tuple[str, ...]] = {}
    for value in globals().values():
        name = getattr(value, "_name", None)
        labels = getattr(value, "_labelnames", None)
        if name and labels is not None:
            contract[str(name)] = tuple(labels)
    return contract


def record_model_components(components: list[dict[str, object]]) -> None:
    """Publish bounded lifecycle/readiness gauges for one status response."""
    for component in components:
        family = str(component.get("component", "UNKNOWN"))
        status = str(component.get("status", "UNKNOWN"))
        if len(family) > 64 or len(status) > 64:
            continue
        for lifecycle_status in _LIFECYCLE_STATES:
            MODEL_LIFECYCLE_STATUS.labels(family, lifecycle_status).set(
                1 if lifecycle_status == status else 0
            )
        readiness = "NOT_READY" if status in {"DATA_NOT_READY", "FAILED_VALIDATION", "REJECTED"} else "AVAILABLE"
        for readiness_status in _READINESS_STATES:
            READINESS_STATUS.labels(family, readiness_status).set(
                1 if readiness_status == readiness else 0
            )


def record_drift_status(status: str) -> None:
    """Publish one-hot drift status without property/model labels."""
    normalized = status if status in _DRIFT_STATES else "NO_SIGNAL"
    for drift_status in _DRIFT_STATES:
        DRIFT_STATUS.labels(drift_status).set(1 if drift_status == normalized else 0)
