from __future__ import annotations

from datetime import date, datetime, time, timezone
from enum import StrEnum
from typing import Annotated, Any, Literal, TypeAlias
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class LanguageProfileV1(StrEnum):
    DARIJA_ARABIC = "DARIJA_ARABIC"
    DARIJA_LATIN = "DARIJA_LATIN"
    DARIJA_MIXED_FRENCH = "DARIJA_MIXED_FRENCH"
    ARABIC = "ARABIC"
    FRENCH = "FRENCH"
    ENGLISH = "ENGLISH"
    UNKNOWN = "UNKNOWN"


class AssistantIntentCategory(StrEnum):
    CONVERSATION = "CONVERSATION"
    PROPERTY_QUERY = "PROPERTY_QUERY"
    ROOM_QUERY = "ROOM_QUERY"
    DEVICE_QUERY = "DEVICE_QUERY"
    SCHEDULE_QUERY = "SCHEDULE_QUERY"
    SCENE_QUERY = "SCENE_QUERY"
    AUTOMATION_QUERY = "AUTOMATION_QUERY"
    AUTOMATION_ACTION_REQUEST = "AUTOMATION_ACTION_REQUEST"
    RECOMMENDATION_QUERY = "RECOMMENDATION_QUERY"
    EXPLAIN_RECOMMENDATION = "EXPLAIN_RECOMMENDATION"
    DEVICE_ACTION_REQUEST = "DEVICE_ACTION_REQUEST"
    SCHEDULE_ACTION_REQUEST = "SCHEDULE_ACTION_REQUEST"
    SCENE_ACTION_REQUEST = "SCENE_ACTION_REQUEST"
    WORKFLOW_REQUEST = "WORKFLOW_REQUEST"
    CLARIFICATION = "CLARIFICATION"
    UNKNOWN = "UNKNOWN"


class RequestedAction(StrEnum):
    TURN_ON = "TURN_ON"
    TURN_OFF = "TURN_OFF"
    OPEN = "OPEN"
    CLOSE = "CLOSE"
    LOCK = "LOCK"
    UNLOCK = "UNLOCK"
    SET_BRIGHTNESS = "SET_BRIGHTNESS"
    SET_POSITION = "SET_POSITION"
    SET_TEMPERATURE = "SET_TEMPERATURE"
    SET_MODE = "SET_MODE"
    SET_FAN_SPEED = "SET_FAN_SPEED"
    CREATE = "CREATE"
    UPDATE = "UPDATE"
    CANCEL = "CANCEL"
    NEXT = "NEXT"
    DETAIL = "DETAIL"
    RUN = "RUN"
    ENABLE = "ENABLE"
    DISABLE = "DISABLE"
    DELETE = "DELETE"


class AutomationSpecV1(BaseModel):
    """Bounded rule semantics; no arbitrary condition/action JSON from a provider."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, max_length=120)
    scene_reference: str | None = Field(default=None, max_length=160)
    source_device_reference: str | None = Field(default=None, max_length=160)
    trigger_type: Literal["TELEMETRY_THRESHOLD", "DEVICE_STATE_CHANGED"] | None = None
    source_field: str | None = Field(default=None, max_length=50)
    comparison_operator: Literal["GT", "GTE", "LT", "LTE", "EQ", "NEQ"] | None = None
    comparison_value: float | str | bool | None = None
    reset_value: float | str | bool | None = None
    cooldown_seconds: int | None = Field(default=None, ge=0, le=604800)
    enabled: bool | None = None


class ConfirmationState(StrEnum):
    NO_CONFIRMATION_REQUIRED = "NO_CONFIRMATION_REQUIRED"
    CONFIRMATION_REQUIRED = "CONFIRMATION_REQUIRED"
    CONFIRMED = "CONFIRMED"
    CANCELLED = "CANCELLED"
    EXPIRED = "EXPIRED"


class SemanticReferenceKindV1(StrEnum):
    """Provider-facing reference semantics; never an authorization decision."""

    EXPLICIT_RESOURCE = "EXPLICIT_RESOURCE"
    LAST_RESOLVED_RESOURCE = "LAST_RESOLVED_RESOURCE"
    LAST_RESULT_ITEM = "LAST_RESULT_ITEM"
    LAST_ROOM = "LAST_ROOM"
    PENDING_PLAN = "PENDING_PLAN"


class PendingPlanActionV1(StrEnum):
    MODIFY_PENDING_PLAN = "MODIFY_PENDING_PLAN"
    CANCEL_PENDING_PLAN = "CANCEL_PENDING_PLAN"


class _AssistantContextReferenceBaseV1(BaseModel):
    """Provider-selected reference hint; never proof of authorization."""

    model_config = ConfigDict(extra="forbid")


class ExplicitResourceReferenceV1(_AssistantContextReferenceBaseV1):
    kind: Literal[SemanticReferenceKindV1.EXPLICIT_RESOURCE]
    reference: str = Field(min_length=1, max_length=160)


class LastResolvedResourceReferenceV1(_AssistantContextReferenceBaseV1):
    kind: Literal[SemanticReferenceKindV1.LAST_RESOLVED_RESOURCE]
    reference: str | None = Field(max_length=160)


class LastResultItemReferenceV1(_AssistantContextReferenceBaseV1):
    kind: Literal[SemanticReferenceKindV1.LAST_RESULT_ITEM]
    ordinal: int = Field(ge=1, le=20)


class LastRoomReferenceV1(_AssistantContextReferenceBaseV1):
    kind: Literal[SemanticReferenceKindV1.LAST_ROOM]
    reference: str = Field(min_length=1, max_length=160)


class PendingPlanReferenceV1(_AssistantContextReferenceBaseV1):
    kind: Literal[SemanticReferenceKindV1.PENDING_PLAN]
    reference: str = Field(min_length=1, max_length=160)


# One discriminated union is the source of truth for Python validation and the
# generated provider schema.  Spring's DTO intentionally projects these
# mutually exclusive shapes into kind/reference/ordinal nullable fields.
AssistantContextReferenceV1: TypeAlias = Annotated[
    ExplicitResourceReferenceV1
    | LastResolvedResourceReferenceV1
    | LastResultItemReferenceV1
    | LastRoomReferenceV1
    | PendingPlanReferenceV1,
    Field(discriminator="kind"),
]


class AssistantContextDirectiveV1(BaseModel):
    """Typed follow-up semantics, separate from resource authorization."""

    model_config = ConfigDict(extra="forbid")

    reuse_previous_operation: bool = False
    reuse_previous_capability: bool = False
    parameter_override: float | str | None = None
    target_replacement: bool = False
    pending_plan_action: PendingPlanActionV1 | None = None


class DeviceActionPolicyDecision(StrEnum):
    NO_CONFIRMATION_REQUIRED = "NO_CONFIRMATION_REQUIRED"
    CONFIRMATION_REQUIRED = "CONFIRMATION_REQUIRED"
    BLOCKED = "BLOCKED"


class DeviceActionProposalStatus(StrEnum):
    PROPOSED = "PROPOSED"
    CONFIRMED = "CONFIRMED"
    CANCELLED = "CANCELLED"
    EXPIRED = "EXPIRED"
    EXECUTED = "EXECUTED"


class DeviceActionResultStatus(StrEnum):
    COMMAND_ACCEPTED = "COMMAND_ACCEPTED"
    DEVICE_CONFIRMED = "DEVICE_CONFIRMED"
    ALREADY_SATISFIED = "ALREADY_SATISFIED"
    ALREADY_EXECUTED = "ALREADY_EXECUTED"
    CONTROLLER_OFFLINE = "CONTROLLER_OFFLINE"
    UNKNOWN_STATE = "UNKNOWN_STATE"
    FAILED = "FAILED"
    BLOCKED = "BLOCKED"
    EXPIRED = "EXPIRED"
    CANCELLED = "CANCELLED"


class CreationProposalStatus(StrEnum):
    PROPOSED = "PROPOSED"
    CONFIRMED = "CONFIRMED"
    CREATED = "CREATED"
    CANCELLED = "CANCELLED"
    EXPIRED = "EXPIRED"
    REJECTED = "REJECTED"


class CreationResultStatus(StrEnum):
    CREATED = "CREATED"
    ALREADY_CREATED = "ALREADY_CREATED"
    CANCELLED = "CANCELLED"
    EXPIRED = "EXPIRED"
    CONFLICT = "CONFLICT"
    VALIDATION_FAILED = "VALIDATION_FAILED"
    FORBIDDEN = "FORBIDDEN"
    UNAVAILABLE = "UNAVAILABLE"


class ScheduleRecurrenceV1(StrEnum):
    ONCE = "ONCE"
    DAILY = "DAILY"
    WEEKDAYS = "WEEKDAYS"
    WEEKENDS = "WEEKENDS"
    CUSTOM_DAYS = "CUSTOM_DAYS"


class GenerativeRuntimeStatus(StrEnum):
    LLM_AVAILABLE = "LLM_AVAILABLE"
    LLM_NOT_CONFIGURED = "LLM_NOT_CONFIGURED"
    LLM_TIMEOUT = "LLM_TIMEOUT"
    LLM_PROVIDER_ERROR = "LLM_PROVIDER_ERROR"
    LLM_INVALID_RESPONSE = "LLM_INVALID_RESPONSE"
    LLM_RATE_LIMITED = "LLM_RATE_LIMITED"
    BLOCKED = "BLOCKED"
    OK = "OK"


class AssistantResponseType(StrEnum):
    """Owner-safe outcome categories for a conversational turn."""

    ANSWER = "ANSWER"
    CLARIFICATION = "CLARIFICATION"
    NOT_FOUND = "NOT_FOUND"
    UNAVAILABLE = "UNAVAILABLE"
    ACTION_NOT_ENABLED = "ACTION_NOT_ENABLED"
    CONTEXT_EXPIRED = "CONTEXT_EXPIRED"
    SAFE_ERROR = "SAFE_ERROR"


class AssistantEvidenceV1(BaseModel):
    """Minimal internal evidence handle for a grounded answer.

    The response contract intentionally contains no raw tool payload, IDs,
    credentials, prompts, or provider metadata.  Owner clients may use only
    ``evidence_count``; this record exists for audit and test assertions.
    """

    model_config = ConfigDict(extra="forbid")

    tool_name: str = Field(min_length=1, max_length=64)
    result_status: str = Field(min_length=1, max_length=64)
    tool_result_reference: str | None = Field(default=None, max_length=160)
    property_context_reference: str | None = Field(default=None, max_length=160)
    generated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class RecommendationExplanationEvidenceV1(BaseModel):
    """Versioned, owner-safe evidence for a recommendation explanation.

    This is deliberately an observation contract, not a model-debug dump.
    Numeric fields are optional and can only be rendered when present in the
    authorized Spring projection.  Forbidden internal/energy claims are
    rejected before language rendering.
    """

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    recommendation_reference: str = Field(min_length=1, max_length=160)
    recommendation_type: str = Field(default="UNKNOWN", max_length=64)
    evidence_kind: str = Field(default="OBSERVED_BEHAVIOR", max_length=64)
    observed_behavior_summary: str | None = Field(default=None, max_length=500)
    local_time_window: str | None = Field(default=None, max_length=80)
    distinct_day_count: int | None = Field(default=None, ge=0, le=366)
    occurrence_count: int | None = Field(default=None, ge=0, le=100000)
    existing_schedule_status: str | None = Field(default=None, max_length=64)
    decision_outcome: str | None = Field(default=None, max_length=64)
    data_readiness: str | None = Field(default=None, max_length=64)
    timing_source: str | None = Field(default=None, max_length=80)
    evidence_factors: list[str] = Field(default_factory=list, max_length=10, alias="explanation_factors")
    limitations: list[str] = Field(default_factory=list, max_length=10)
    evidence_source: str = Field(default="DETERMINISTIC", max_length=32)
    generated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    @property
    def explanation_factors(self) -> list[str]:
        """Compatibility name used by the evidence contract prose."""
        return self.evidence_factors

    @field_validator("recommendation_reference", "recommendation_type", "evidence_kind", "existing_schedule_status", "decision_outcome", "data_readiness", "timing_source", "evidence_source", mode="before")
    @classmethod
    def bounded_text(cls, value: Any) -> Any:
        if value is None:
            return value
        return str(value)[:160]

    @field_validator("evidence_factors", "limitations", mode="before")
    @classmethod
    def bounded_text_list(cls, value: Any) -> list[str]:
        if value is None:
            return []
        if not isinstance(value, (list, tuple)):
            raise ValueError("EXPLANATION_FACTORS_INVALID")
        return [str(item)[:240] for item in list(value)[:10]]

    @field_validator("observed_behavior_summary", "local_time_window", mode="before")
    @classmethod
    def bounded_optional_text(cls, value: Any) -> Any:
        return None if value is None else str(value)[:500]

    @classmethod
    def from_tool_data(cls, data: Any) -> "RecommendationExplanationEvidenceV1":
        if not isinstance(data, dict):
            raise ValueError("EXPLANATION_EVIDENCE_MISSING")
        aliases = {
            "recommendationReference": "recommendation_reference",
            "recommendationType": "recommendation_type",
            "evidenceKind": "evidence_kind",
            "observedBehaviorSummary": "observed_behavior_summary",
            "localTimeWindow": "local_time_window",
            "distinctDayCount": "distinct_day_count",
            "occurrenceCount": "occurrence_count",
            "existingScheduleStatus": "existing_schedule_status",
            "decisionOutcome": "decision_outcome",
            "dataReadiness": "data_readiness",
            "timingSource": "timing_source",
            "explanationFactors": "evidence_factors",
            "factors": "evidence_factors",
            "evidenceSource": "evidence_source",
            "generatedAt": "generated_at",
        }
        normalized = {aliases.get(str(k), str(k)): v for k, v in data.items()}
        evidence = cls.model_validate(normalized)
        if str(evidence.evidence_source).upper() not in {"DETERMINISTIC", "LEARNED", "HYBRID", "AUTHORITATIVE", "UNKNOWN"}:
            raise ValueError("EXPLANATION_EVIDENCE_SOURCE_UNSUPPORTED")
        if str(evidence.timing_source or "").upper() in {"FAILED_LEARNED_MODEL", "FAILED_VALIDATION", "LEARNED_TIME_WINDOW_FAILED"}:
            raise ValueError("FAILED_TIMING_SOURCE_NOT_ALLOWED")
        forbidden = ("score", "confidence", "probability", "shap", "mlflow", "artifact", "feature vector", "feature_vector", "energy", "savings", "kwh")
        haystack = " ".join([str(evidence.observed_behavior_summary or ""), *evidence.evidence_factors, *evidence.limitations]).casefold()
        if any(term in haystack for term in forbidden):
            raise ValueError("EXPLANATION_EVIDENCE_UNSAFE")
        return evidence


class ConversationMessageV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: str = Field(pattern=r"^(user|assistant|system)$")
    content: str = Field(min_length=1, max_length=4000)
    occurred_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class PendingAssistantActionV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    intent: AssistantIntentCategory
    requested_action: RequestedAction | None = None
    room_reference: str | None = Field(default=None, max_length=160)
    device_reference: str | None = Field(default=None, max_length=160)
    parameter_value: float | str | None = None
    temporal_expression: str | None = Field(default=None, max_length=160)
    confirmation_state: ConfirmationState = ConfirmationState.CONFIRMATION_REQUIRED
    expires_at: datetime | None = None


class AssistantDeviceActionProposalV1(BaseModel):
    """Inert, versioned proposal bound to one authorized device context.

    This object is deliberately not a DeviceCommand.  It can be rendered to
    an Owner and must pass Spring confirmation/authorization before execution.
    """

    model_config = ConfigDict(extra="forbid")

    proposal_id: UUID = Field(default_factory=uuid4)
    conversation_id: UUID
    property_context_id: str = Field(min_length=1, max_length=160)
    resolved_room: str = Field(min_length=1, max_length=160)
    resolved_device: str = Field(min_length=1, max_length=160)
    capability: str = Field(min_length=1, max_length=64)
    normalized_action: RequestedAction
    normalized_value: float | str | None = None
    confirmation_required: DeviceActionPolicyDecision = DeviceActionPolicyDecision.CONFIRMATION_REQUIRED
    status: DeviceActionProposalStatus = DeviceActionProposalStatus.PROPOSED
    expires_at: datetime
    correlation_id: str | None = Field(default=None, max_length=128)

    @field_validator("expires_at")
    @classmethod
    def aware_expiry(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("ACTION_PROPOSAL_EXPIRY_MUST_BE_UTC")
        return value


class AssistantDeviceActionResultV1(BaseModel):
    """Typed result of the authoritative Spring execution path."""

    model_config = ConfigDict(extra="forbid")

    proposal_id: UUID
    execution_id: str | None = Field(default=None, max_length=128)
    result_status: DeviceActionResultStatus
    device_reference: str = Field(min_length=1, max_length=160)
    action: RequestedAction
    value: float | str | None = None
    command_status: str | None = Field(default=None, max_length=32)
    physical_outcome: str | None = Field(default=None, max_length=64)
    executed_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    correlation_id: str | None = Field(default=None, max_length=128)


class TemporalSpecificationV1(BaseModel):
    """M6-compatible local schedule time; never a server/browser time."""

    model_config = ConfigDict(extra="forbid")

    recurrence_type: ScheduleRecurrenceV1
    local_time: time
    timezone: str = Field(min_length=1, max_length=64)
    start_date: date
    end_date: date | None = None
    days_of_week: list[int] = Field(default_factory=list, max_length=7)
    source_expression: str | None = Field(default=None, max_length=160)

    @field_validator("timezone")
    @classmethod
    def valid_zone(cls, value: str) -> str:
        from zoneinfo import ZoneInfo
        try:
            ZoneInfo(value.strip())
        except Exception as error:
            raise ValueError("INVALID_PROPERTY_TIMEZONE") from error
        return value.strip()

    @field_validator("days_of_week")
    @classmethod
    def valid_days(cls, value: list[int]) -> list[int]:
        if any(day < 1 or day > 7 for day in value) or len(set(value)) != len(value):
            raise ValueError("INVALID_SCHEDULE_DAYS")
        return sorted(value)


class AssistantScheduleProposalV1(BaseModel):
    """Inert, versioned conversational schedule proposal."""

    model_config = ConfigDict(extra="forbid")

    proposal_id: UUID = Field(default_factory=uuid4)
    conversation_id: UUID
    property_context_reference: str = Field(min_length=1, max_length=160)
    display_name: str = Field(min_length=1, max_length=120)
    scene_reference: str | None = Field(default=None, max_length=160)
    room_reference: str = Field(min_length=1, max_length=160)
    device_reference: str = Field(min_length=1, max_length=160)
    capability: str = Field(min_length=1, max_length=64)
    normalized_action: RequestedAction
    normalized_value: float | str | None = None
    temporal: TemporalSpecificationV1
    enabled_on_create: bool = True
    confirmation_state: ConfirmationState = ConfirmationState.CONFIRMATION_REQUIRED
    status: CreationProposalStatus = CreationProposalStatus.PROPOSED
    expires_at: datetime
    proposal_version: int = Field(default=1, ge=1, le=100)
    correlation_id: str | None = Field(default=None, max_length=128)

    @field_validator("expires_at")
    @classmethod
    def aware_expiry(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("CREATION_PROPOSAL_EXPIRY_MUST_BE_UTC")
        return value


class AssistantSceneActionProposalV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    execution_order: int = Field(ge=1, le=100)
    room_reference: str = Field(min_length=1, max_length=160)
    device_reference: str = Field(min_length=1, max_length=160)
    capability: str = Field(min_length=1, max_length=64)
    normalized_action: RequestedAction
    normalized_value: float | str | None = None


class AssistantSceneProposalV1(BaseModel):
    """Fully resolved, inert scene definition; every action is validated again by Spring."""

    model_config = ConfigDict(extra="forbid")

    proposal_id: UUID = Field(default_factory=uuid4)
    conversation_id: UUID
    property_context_reference: str = Field(min_length=1, max_length=160)
    display_name: str = Field(min_length=1, max_length=120)
    actions: list[AssistantSceneActionProposalV1] = Field(min_length=1, max_length=100)
    confirmation_state: ConfirmationState = ConfirmationState.CONFIRMATION_REQUIRED
    status: CreationProposalStatus = CreationProposalStatus.PROPOSED
    expires_at: datetime
    proposal_version: int = Field(default=1, ge=1, le=100)
    correlation_id: str | None = Field(default=None, max_length=128)

    @field_validator("expires_at")
    @classmethod
    def aware_expiry(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("CREATION_PROPOSAL_EXPIRY_MUST_BE_UTC")
        return value


class AssistantScheduleCreationResultV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposal_id: UUID
    resource_reference: str | None = Field(default=None, max_length=160)
    display_name: str
    status: CreationResultStatus
    summary: str | None = Field(default=None, max_length=1000)
    timezone: str | None = Field(default=None, max_length=64)
    recurrence: str | None = Field(default=None, max_length=32)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    correlation_id: str | None = Field(default=None, max_length=128)


class AssistantSceneCreationResultV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposal_id: UUID
    resource_reference: str | None = Field(default=None, max_length=160)
    display_name: str
    status: CreationResultStatus
    summary: str | None = Field(default=None, max_length=1000)
    action_count: int = Field(default=0, ge=0, le=100)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    correlation_id: str | None = Field(default=None, max_length=128)


class WorkflowStateV1(StrEnum):
    DRAFT = "DRAFT"
    NEEDS_CLARIFICATION = "NEEDS_CLARIFICATION"
    VALIDATING = "VALIDATING"
    READY_FOR_CONFIRMATION = "READY_FOR_CONFIRMATION"
    CONFIRMED = "CONFIRMED"
    EXECUTING = "EXECUTING"
    PARTIALLY_COMPLETED = "PARTIALLY_COMPLETED"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"
    EXPIRED = "EXPIRED"


class WorkflowStepTypeV1(StrEnum):
    READ_STATE = "READ_STATE"
    DEVICE_ACTION = "DEVICE_ACTION"
    CREATE_SCHEDULE = "CREATE_SCHEDULE"
    CREATE_SCENE = "CREATE_SCENE"
    ACCEPT_RECOMMENDATION = "ACCEPT_RECOMMENDATION"


class WorkflowStepStatusV1(StrEnum):
    PENDING = "PENDING"
    VALIDATED = "VALIDATED"
    SUCCESS = "SUCCESS"
    ALREADY_SATISFIED = "ALREADY_SATISFIED"
    SKIPPED_CONDITION = "SKIPPED_CONDITION"
    FAILED = "FAILED"
    BLOCKED = "BLOCKED"
    UNAVAILABLE = "UNAVAILABLE"
    IDEMPOTENT_REPLAY = "IDEMPOTENT_REPLAY"


# Naming aliases keep the contract ergonomic for callers that use
# ``WorkflowStatus``/``WorkflowStepKind`` terminology.
WorkflowStatusV1 = WorkflowStateV1
WorkflowStepKindV1 = WorkflowStepTypeV1


class AssistantWorkflowStepV1(BaseModel):
    """A closed, typed step; arbitrary execution payloads are forbidden."""

    model_config = ConfigDict(extra="forbid")

    step_id: str = Field(min_length=1, max_length=64)
    step_type: WorkflowStepTypeV1
    dependency_step_ids: list[str] = Field(default_factory=list, max_length=16)
    property_context_reference: str = Field(min_length=1, max_length=160)
    room_reference: str | None = Field(default=None, max_length=160)
    device_reference: str | None = Field(default=None, max_length=160)
    arguments: dict[str, Any] = Field(default_factory=dict)
    condition: dict[str, Any] = Field(default_factory=dict)
    validation_status: WorkflowStepStatusV1 = WorkflowStepStatusV1.PENDING
    execution_status: WorkflowStepStatusV1 = WorkflowStepStatusV1.PENDING

    @field_validator("arguments", "condition")
    @classmethod
    def reject_untrusted_execution_fields(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        if value is None:
            return None
        if len(value) > 20:
            raise ValueError("WORKFLOW_ARGUMENTS_TOO_LARGE")
        forbidden = {"url", "uri", "sql", "query", "shell", "command", "mqtt", "topic", "method", "repository", "code"}
        def unsafe(item: Any) -> bool:
            if isinstance(item, dict):
                return any(str(key).casefold() in forbidden or unsafe(child) for key, child in item.items())
            if isinstance(item, list):
                return any(unsafe(child) for child in item[:20])
            return False
        if unsafe(value):
            raise ValueError("WORKFLOW_ARGUMENTS_UNSAFE")
        return value


class AssistantWorkflowPlanV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    workflow_id: UUID = Field(default_factory=uuid4)
    conversation_id: UUID
    property_context_reference: str = Field(min_length=1, max_length=160)
    workflow_type: str = Field(min_length=1, max_length=64)
    source_text: str | None = Field(default=None, max_length=2000)
    steps: list[AssistantWorkflowStepV1] = Field(min_length=1, max_length=12)
    confirmation_required: bool = True
    plan_version: int = Field(default=1, ge=1, le=100)
    expires_at: datetime
    status: WorkflowStateV1 = WorkflowStateV1.DRAFT
    correlation_id: str | None = Field(default=None, max_length=128)

    @field_validator("confirmation_required")
    @classmethod
    def require_boolean_policy_value(cls, value: bool) -> bool:
        """Allow the versioned risk policy to mark safe plans direct.

        The value is only a plan-policy result.  Authorization and canonical
        execution remain outside this schema and are rechecked by the gateway.
        """
        return bool(value)

    @field_validator("expires_at")
    @classmethod
    def aware_expiry(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("WORKFLOW_EXPIRY_MUST_BE_UTC")
        return value

    @field_validator("steps")
    @classmethod
    def unique_steps_and_property(cls, value: list[AssistantWorkflowStepV1], info):
        ids = [step.step_id for step in value]
        if len(set(ids)) != len(ids):
            raise ValueError("WORKFLOW_DUPLICATE_STEP_ID")
        property_ref = info.data.get("property_context_reference")
        if property_ref and any(step.property_context_reference != property_ref for step in value):
            raise ValueError("WORKFLOW_CROSS_PROPERTY_STEP")
        return value


class AssistantWorkflowStepResultV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    step_id: str = Field(min_length=1, max_length=64)
    step_type: WorkflowStepTypeV1
    status: WorkflowStepStatusV1
    resource_reference: str | None = Field(default=None, max_length=160)
    summary: str | None = Field(default=None, max_length=500)
    error_code: str | None = Field(default=None, max_length=64)
    condition_evaluated: bool = False


class AssistantWorkflowResultV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    workflow_id: UUID
    overall_status: WorkflowStateV1
    step_results: list[AssistantWorkflowStepResultV1] = Field(default_factory=list, max_length=12)
    completed_count: int = Field(default=0, ge=0, le=12)
    failed_count: int = Field(default=0, ge=0, le=12)
    skipped_count: int = Field(default=0, ge=0, le=12)
    started_at: datetime | None = None
    completed_at: datetime | None = None
    correlation_id: str | None = Field(default=None, max_length=128)

    def owner_view(self) -> dict[str, Any]:
        """Owner-safe result projection without internal step diagnostics."""
        return {
            "workflow_id": str(self.workflow_id),
            "status": self.overall_status.value,
            "completed_count": self.completed_count,
            "failed_count": self.failed_count,
            "skipped_count": self.skipped_count,
            "steps": [
                {"status": item.status.value, "summary": item.summary}
                for item in self.step_results
            ],
            "started_at": self.started_at.isoformat() if self.started_at else None,
            "completed_at": self.completed_at.isoformat() if self.completed_at else None,
        }


class AssistantIntentV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    intent: AssistantIntentCategory
    language: LanguageProfileV1
    response_language: LanguageProfileV1
    room_reference: str | None = Field(default=None, max_length=160)
    device_reference: str | None = Field(default=None, max_length=160)
    recommendation_reference: str | None = Field(default=None, max_length=160)
    requested_action: RequestedAction | None = None
    parameter_value: float | str | None = None
    temporal_expression: str | None = Field(default=None, max_length=160)
    workflow_steps: list[AssistantWorkflowStepV1] = Field(default_factory=list, max_length=8)
    needs_clarification: bool = False
    clarification_question: str | None = Field(default=None, max_length=500)
    confirmation_state: ConfirmationState = ConfirmationState.NO_CONFIRMATION_REQUIRED
    execution_allowed: bool = False
    safety_reason: str = "R15.1_FOUNDATION_NON_EXECUTING"
    context_reference: AssistantContextReferenceV1 | None = None
    context_directive: AssistantContextDirectiveV1 | None = None
    automation_spec: AutomationSpecV1 | None = None

    @model_validator(mode="after")
    def canonicalize_parameterless_power_action(self) -> AssistantIntentV1:
        """Keep the provider's redundant power state out of canonical parameters.

        Only a value that repeats the selected operation is redundant. A
        conflicting or unrelated value is invalid, not a value to discard.
        """
        expected = {
            RequestedAction.TURN_ON: "ON",
            RequestedAction.TURN_OFF: "OFF",
        }.get(self.requested_action)
        if expected is None or self.parameter_value is None:
            return self
        if type(self.parameter_value) is str and self.parameter_value == expected:
            self.parameter_value = None
            return self
        raise ValueError("PARAMETERLESS_POWER_ACTION_VALUE_INVALID")

    @field_validator("clarification_question")
    @classmethod
    def question_requires_clarification(cls, value: str | None, info):
        if value and not info.data.get("needs_clarification", False):
            raise ValueError("clarification_question requires needs_clarification=true")
        return value


class SafeValidationDiagnosticV1(BaseModel):
    """Bounded schema failure facts safe for internal evaluation artifacts.

    This intentionally excludes submitted values, prompts, provider content,
    reasoning, credentials, and HTTP headers.
    """

    model_config = ConfigDict(extra="forbid")

    category: Literal[
        "MISSING_REQUIRED_FIELD",
        "WRONG_TYPE",
        "INVALID_ENUM",
        "ADDITIONAL_PROPERTY",
        "INVALID_NESTED_PLAN_FIELD",
        "INVALID_CONTEXT_REFERENCE_SHAPE",
        "SCHEMA_VALIDATION_FAILED",
    ]
    json_path: str = Field(max_length=160)
    schema_path: str = Field(max_length=220)
    expected_contract: str | None = Field(default=None, max_length=100)
    actual_type: str | None = Field(default=None, max_length=32)
    missing_required_field: str | None = Field(default=None, max_length=64)
    invalid_enum_field: str | None = Field(default=None, max_length=64)
    additional_property: str | None = Field(default=None, max_length=64)
    provider_outcome: Literal["PROVIDER_SCHEMA_FAILURE"] = "PROVIDER_SCHEMA_FAILURE"


class SafeProviderAttemptDiagnosticsV1(BaseModel):
    """Bounded transport facts for internal acceptance/reliability evidence."""

    model_config = ConfigDict(extra="forbid")

    provider_attempt_count: int = Field(ge=0, le=3)
    rate_limit_retry_count: int = Field(ge=0, le=2)
    final_http_classification: Literal[
        "NOT_ATTEMPTED", "HTTP_2XX", "HTTP_4XX", "HTTP_429", "HTTP_5XX",
        "NETWORK_TIMEOUT", "NETWORK_ERROR",
    ]
    retry_after_present: bool = False
    retry_after_bucket: Literal["NONE", "INVALID", "UNDER_1S", "1_TO_5S", "5_TO_30S", "OVER_30S"] = "NONE"
    reset_metadata_present: bool = False
    prompt_version: str | None = Field(default=None, max_length=64)
    prompt_template_sha256: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")
    provider_intent: str | None = Field(default=None, max_length=64)
    provider_operation: str | None = Field(default=None, max_length=64)
    provider_context_reference_kind: str | None = Field(default=None, max_length=64)
    provider_context_reference_ordinal: int | None = Field(default=None, ge=1, le=20)
    request_current_turn_present: bool = False
    request_result_set_present: bool = False
    request_result_set_count: int = Field(default=0, ge=0, le=20)
    request_ordinal_context_available: bool = False
    request_device_action_capability_present: bool = False
    ml_plan_intent: str | None = Field(default=None, max_length=64)
    ml_plan_operation: str | None = Field(default=None, max_length=64)
    ml_plan_context_reference_kind: str | None = Field(default=None, max_length=64)
    ml_plan_context_reference_ordinal: int | None = Field(default=None, ge=1, le=20)


class AssistantSemanticPlanV1(BaseModel):
    """Provider-neutral semantic result consumed by Spring only.

    This is intentionally an interpretation contract, not an authorization
    or execution contract.  The provider cannot grant access, choose final
    risk, or report physical success.
    """

    model_config = ConfigDict(extra="forbid")

    schema_version: str = Field(default="assistant_semantic_plan_v1", max_length=64)
    property_reference: str = Field(min_length=1, max_length=160)
    status: GenerativeRuntimeStatus
    intent: AssistantIntentV1 | None = None
    provider: str = Field(default="unknown", max_length=64)
    model: str | None = Field(default=None, max_length=160)
    safe_error_code: str | None = Field(default=None, max_length=64)
    context_resolution: str = Field(default="NOT_APPLICABLE", max_length=32)
    safe_validation_diagnostics: list[SafeValidationDiagnosticV1] = Field(default_factory=list, max_length=8)
    safe_provider_diagnostics: SafeProviderAttemptDiagnosticsV1 | None = None


class AssistantResponseV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    conversation_id: UUID | None = None
    response_text: str = Field(min_length=1, max_length=4000)
    language: LanguageProfileV1
    intent: AssistantIntentCategory
    status: GenerativeRuntimeStatus = GenerativeRuntimeStatus.OK
    intent_contract: AssistantIntentV1
    pending_action: PendingAssistantActionV1 | None = None
    device_action_proposal: AssistantDeviceActionProposalV1 | None = None
    device_action_result: AssistantDeviceActionResultV1 | None = None
    schedule_proposal: AssistantScheduleProposalV1 | None = None
    scene_proposal: AssistantSceneProposalV1 | None = None
    schedule_creation_result: AssistantScheduleCreationResultV1 | None = None
    scene_creation_result: AssistantSceneCreationResultV1 | None = None
    provider: str = "deterministic_foundation"
    policy_version: str = "casahost_assistant_policy_v1"
    explanation_policy_version: str | None = None
    response_type: AssistantResponseType = AssistantResponseType.ANSWER
    requires_clarification: bool = False
    clarification_options: list[str] = Field(default_factory=list, max_length=10)
    action_request_detected: bool = False
    action_execution_status: str = Field(default="NOT_EXECUTED", max_length=64)
    evidence_count: int = Field(default=0, ge=0, le=10)
    evidence: list[AssistantEvidenceV1] = Field(default_factory=list, max_length=10)
    generated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    def owner_view(self) -> dict[str, Any]:
        """Return the deliberately small product-facing projection.

        Internal provider/policy/evidence fields remain available to the
        evaluation harness but are never required by an Owner client.
        """
        return {
            "conversation_id": str(self.conversation_id) if self.conversation_id else None,
            "language": self.language.value,
            "response_type": self.response_type.value,
            "message": self.response_text,
            "intent": self.intent.value,
            "requires_clarification": self.requires_clarification,
            "clarification_options": list(self.clarification_options),
            "action_request_detected": self.action_request_detected,
            "action_execution_status": self.action_execution_status,
            "evidence_count": self.evidence_count,
            "generated_at": self.generated_at.isoformat(),
        }

    @field_validator("clarification_options")
    @classmethod
    def bounded_options(cls, value: list[str]) -> list[str]:
        return [str(item)[:160] for item in value]


class SemanticEntityTypeV1(StrEnum):
    PROPERTY = "PROPERTY"
    ROOM = "ROOM"
    DEVICE = "DEVICE"
    SCENE = "SCENE"
    SCHEDULE = "SCHEDULE"
    RECOMMENDATION = "RECOMMENDATION"


class SemanticResolutionStatusV1(StrEnum):
    RESOLVED = "RESOLVED"
    AMBIGUOUS = "AMBIGUOUS"
    NOT_FOUND = "NOT_FOUND"
    CONTEXT_EXPIRED = "CONTEXT_EXPIRED"
    UNAUTHORIZED = "UNAUTHORIZED"
    DOMAIN_UNSUPPORTED = "DOMAIN_UNSUPPORTED"


class SemanticResolutionBasisV1(StrEnum):
    EXACT_NAME = "EXACT_NAME"
    KNOWN_ALIAS = "KNOWN_ALIAS"
    CONTEXT_REFERENCE = "CONTEXT_REFERENCE"
    RESULT_SET_ORDINAL = "RESULT_SET_ORDINAL"
    NORMALIZED_LEXICAL = "NORMALIZED_LEXICAL"
    FUZZY = "FUZZY"
    NONE = "NONE"


class SemanticConfidenceClassV1(StrEnum):
    HIGH = "HIGH"
    MEDIUM = "MEDIUM"
    LOW = "LOW"
    NONE = "NONE"


class SemanticReferentV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entity_type: SemanticEntityTypeV1
    safe_reference: str = Field(min_length=1, max_length=160)
    property_context_reference: str = Field(min_length=1, max_length=160)
    context_version: int = Field(default=1, ge=1, le=1000000)
    expires_at: datetime
    display_name: str | None = Field(default=None, max_length=200)
    candidate_set_id: UUID | None = None

    @field_validator("expires_at")
    @classmethod
    def referent_expiry_aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("SEMANTIC_REFERENT_EXPIRY_MUST_BE_UTC")
        return value


class SemanticResultSetV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    result_set_id: UUID = Field(default_factory=uuid4)
    entity_type: SemanticEntityTypeV1
    ordered_references: list[str] = Field(min_length=1, max_length=20)
    property_context_reference: str = Field(min_length=1, max_length=160)
    context_version: int = Field(default=1, ge=1, le=1000000)
    expires_at: datetime

    @field_validator("expires_at")
    @classmethod
    def result_set_expiry_aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("SEMANTIC_RESULT_SET_EXPIRY_MUST_BE_UTC")
        return value

    @field_validator("ordered_references")
    @classmethod
    def unique_result_refs(cls, value: list[str]) -> list[str]:
        cleaned = [str(item).strip()[:160] for item in value if str(item).strip()]
        if not cleaned or len(set(cleaned)) != len(cleaned):
            raise ValueError("SEMANTIC_RESULT_SET_REFERENCES_INVALID")
        return cleaned


class SemanticResolutionResultV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entity_type: SemanticEntityTypeV1
    original_reference: str = Field(min_length=1, max_length=300)
    normalized_reference: str = Field(min_length=1, max_length=300)
    status: SemanticResolutionStatusV1
    resolved_safe_reference: str | None = Field(default=None, max_length=160)
    candidate_safe_references: list[str] = Field(default_factory=list, max_length=10)
    candidate_display_names: list[str] = Field(default_factory=list, max_length=10)
    resolution_basis: SemanticResolutionBasisV1 = SemanticResolutionBasisV1.NONE
    confidence_class: SemanticConfidenceClassV1 = SemanticConfidenceClassV1.NONE
    clarification_required: bool = False
    property_context_reference: str | None = Field(default=None, max_length=160)
    context_version: int | None = Field(default=None, ge=1, le=1000000)

    @model_validator(mode="after")
    def resolution_consistency(self):
        if self.status == SemanticResolutionStatusV1.RESOLVED and not self.resolved_safe_reference:
            raise ValueError("SEMANTIC_RESOLVED_REFERENCE_REQUIRED")
        if self.status != SemanticResolutionStatusV1.RESOLVED and self.resolved_safe_reference:
            raise ValueError("SEMANTIC_NON_RESOLVED_REFERENCE_FORBIDDEN")
        if self.status in {SemanticResolutionStatusV1.AMBIGUOUS, SemanticResolutionStatusV1.CONTEXT_EXPIRED} and not self.clarification_required:
            raise ValueError("SEMANTIC_CLARIFICATION_REQUIRED")
        if self.status == SemanticResolutionStatusV1.RESOLVED and self.clarification_required:
            raise ValueError("SEMANTIC_RESOLVED_CANNOT_REQUIRE_CLARIFICATION")
        return self

    @field_validator("candidate_safe_references")
    @classmethod
    def safe_candidate_refs(cls, value: list[str]) -> list[str]:
        cleaned = [str(item).strip()[:160] for item in value if str(item).strip()]
        if len(set(cleaned)) != len(cleaned):
            raise ValueError("SEMANTIC_CANDIDATES_DUPLICATE")
        return cleaned[:10]

    @field_validator("clarification_required")
    @classmethod
    def clarification_matches_status(cls, value: bool, info):
        status = info.data.get("status")
        if status in {SemanticResolutionStatusV1.AMBIGUOUS, SemanticResolutionStatusV1.CONTEXT_EXPIRED} and not value:
            raise ValueError("SEMANTIC_CLARIFICATION_REQUIRED")
        if status == SemanticResolutionStatusV1.RESOLVED and value:
            raise ValueError("SEMANTIC_RESOLVED_CANNOT_REQUIRE_CLARIFICATION")
        return value

    @field_validator("resolved_safe_reference")
    @classmethod
    def resolved_matches_status(cls, value: str | None, info):
        status = info.data.get("status")
        if status == SemanticResolutionStatusV1.RESOLVED and not value:
            raise ValueError("SEMANTIC_RESOLVED_REFERENCE_REQUIRED")
        if status != SemanticResolutionStatusV1.RESOLVED and value:
            raise ValueError("SEMANTIC_NON_RESOLVED_REFERENCE_FORBIDDEN")
        return value


class ConversationStateV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    conversation_id: UUID = Field(default_factory=uuid4)
    property_context_id: str | None = Field(default=None, max_length=160)
    language_profile: LanguageProfileV1 = LanguageProfileV1.UNKNOWN
    messages: list[ConversationMessageV1] = Field(default_factory=list, max_length=20)
    pending_clarification: str | None = None
    pending_confirmation: PendingAssistantActionV1 | None = None
    pending_device_action: AssistantDeviceActionProposalV1 | None = None
    pending_schedule_proposal: AssistantScheduleProposalV1 | None = None
    pending_scene_proposal: AssistantSceneProposalV1 | None = None
    pending_workflow_plan: AssistantWorkflowPlanV1 | None = None
    last_schedule_creation_result: AssistantScheduleCreationResultV1 | None = None
    last_scene_creation_result: AssistantSceneCreationResultV1 | None = None
    last_workflow_result: AssistantWorkflowResultV1 | None = None
    last_response: AssistantResponseV1 | None = None
    # Bounded, schema-validated read result retained only for the next reply.
    # It never contains credentials, raw entities or unbounded tool payloads.
    last_tool_result: dict[str, Any] | None = None
    # Contextual entity references are only hints for the next turn.  They
    # are never authorization and are invalidated whenever the assistant
    # context/property changes or expires.
    resolved_room_reference: str | None = Field(default=None, max_length=160)
    resolved_device_reference: str | None = Field(default=None, max_length=160)
    # Recommendation references are opaque, bounded handles captured from an
    # authorized list result.  They are never authorization and are cleared
    # when the assistant context/property changes or expires.
    resolved_recommendation_reference: str | None = Field(default=None, max_length=160)
    recommendation_references: list[str] = Field(default_factory=list, max_length=10)
    last_explanation_evidence: dict[str, Any] | None = None
    # R15.8 bounded semantic context.  These are opaque, property-bound
    # handles only; Spring remains the authority for existence and access.
    context_version: int = Field(default=1, ge=1, le=1000000)
    semantic_referents: list[SemanticReferentV1] = Field(default_factory=list, max_length=20)
    semantic_result_sets: list[SemanticResultSetV1] = Field(default_factory=list, max_length=10)
    last_semantic_resolution: SemanticResolutionResultV1 | None = None
    semantic_reset_at: datetime | None = None
    last_action_was_negated: bool = False
    context_expires_at: datetime | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    @field_validator("property_context_id")
    @classmethod
    def reject_blank_context(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("property context cannot be blank")
        return value

    def append_user_message(self, content: str) -> None:
        self.messages.append(ConversationMessageV1(role="user", content=content))
        self.messages = self.messages[-20:]
        self.updated_at = datetime.now(timezone.utc)

    def append_assistant_message(self, content: str) -> None:
        self.messages.append(ConversationMessageV1(role="assistant", content=content))
        self.messages = self.messages[-20:]
        self.updated_at = datetime.now(timezone.utc)

    def remember_referent(self, referent: SemanticReferentV1) -> None:
        """Keep a short, property-bound semantic referent window."""
        self.semantic_referents = [
            item for item in self.semantic_referents
            if not (item.entity_type == referent.entity_type and item.safe_reference == referent.safe_reference)
        ][-19:] + [referent]
        self.updated_at = datetime.now(timezone.utc)

    def remember_result_set(self, result_set: SemanticResultSetV1) -> None:
        self.semantic_result_sets = [item for item in self.semantic_result_sets if item.result_set_id != result_set.result_set_id][-9:] + [result_set]
        self.updated_at = datetime.now(timezone.utc)

    def invalidate_semantic_context(self) -> None:
        """Clear semantic hints without deleting any authoritative data."""
        self.context_version += 1
        self.semantic_referents = []
        self.semantic_result_sets = []
        self.last_semantic_resolution = None
        self.resolved_room_reference = None
        self.resolved_device_reference = None
        self.resolved_recommendation_reference = None
        self.recommendation_references = []
        self.pending_clarification = None
        self.pending_confirmation = None
        self.pending_device_action = None
        self.pending_schedule_proposal = None
        self.pending_scene_proposal = None
        self.pending_workflow_plan = None
        self.semantic_reset_at = datetime.now(timezone.utc)
        self.updated_at = self.semantic_reset_at


class ProviderStructuredResult(BaseModel):
    """Provider adapter result; raw provider payloads are never retained."""

    status: GenerativeRuntimeStatus
    intent: AssistantIntentV1 | None = None
    response_text: str | None = None
    provider: str
    model: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
    safe_error_code: str | None = None
    context_resolution: str = Field(default="NOT_APPLICABLE", max_length=32)
    safe_validation_diagnostics: list[SafeValidationDiagnosticV1] = Field(default_factory=list, max_length=8)
    safe_provider_diagnostics: SafeProviderAttemptDiagnosticsV1 | None = None


__all__ = [
    "AssistantIntentCategory", "AssistantIntentV1", "AssistantSemanticPlanV1", "AssistantResponseV1",
    "AssistantEvidenceV1", "RecommendationExplanationEvidenceV1", "AssistantResponseType", "ConfirmationState", "ConversationMessageV1", "ConversationStateV1",
    "SemanticReferenceKindV1", "PendingPlanActionV1", "AssistantContextReferenceV1", "AssistantContextDirectiveV1",
    "GenerativeRuntimeStatus", "LanguageProfileV1", "PendingAssistantActionV1",
    "AssistantDeviceActionProposalV1", "AssistantDeviceActionResultV1",
    "CreationProposalStatus", "CreationResultStatus", "ScheduleRecurrenceV1",
    "TemporalSpecificationV1", "AssistantScheduleProposalV1", "AssistantSceneActionProposalV1",
    "AssistantSceneProposalV1", "AssistantScheduleCreationResultV1", "AssistantSceneCreationResultV1",
    "WorkflowStateV1", "WorkflowStepTypeV1", "WorkflowStepStatusV1", "AssistantWorkflowStepV1",
    "WorkflowStatusV1", "WorkflowStepKindV1",
    "AssistantWorkflowPlanV1", "AssistantWorkflowStepResultV1", "AssistantWorkflowResultV1",
    "DeviceActionPolicyDecision", "DeviceActionProposalStatus", "DeviceActionResultStatus",
    "ProviderStructuredResult", "SafeValidationDiagnosticV1", "SafeProviderAttemptDiagnosticsV1", "RequestedAction", "SemanticEntityTypeV1",
    "SemanticResolutionStatusV1", "SemanticResolutionBasisV1", "SemanticConfidenceClassV1",
    "SemanticReferentV1", "SemanticResultSetV1", "SemanticResolutionResultV1",
]
