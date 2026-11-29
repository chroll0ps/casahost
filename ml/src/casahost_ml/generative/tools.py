from __future__ import annotations

from datetime import datetime, timezone
from enum import StrEnum
from typing import Any, Protocol
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator

from ..api.tracing import inject_trace_context


class AssistantToolName(StrEnum):
    GET_PROPERTY_SUMMARY = "get_property_summary"
    LIST_ROOMS = "list_rooms"
    LIST_DEVICES = "list_devices"
    GET_DEVICE_STATE = "get_device_state"
    LIST_SCHEDULES = "list_schedules"
    LIST_SCENES = "list_scenes"
    LIST_RECOMMENDATIONS = "list_recommendations"
    GET_RECOMMENDATION_EXPLANATION = "get_recommendation_explanation"


class AssistantToolContextV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    context_id: UUID
    property_id: str | None = Field(default=None, max_length=160)
    expires_at: datetime
    scope: str = Field(default="READ_ONLY", pattern=r"^READ_ONLY$")

    @field_validator("expires_at")
    @classmethod
    def require_aware_expiry(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("ASSISTANT_CONTEXT_EXPIRY_MUST_BE_UTC")
        return value

    def is_expired(self) -> bool:
        return self.expires_at <= datetime.now(timezone.utc)


class ListDevicesInputV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    room_reference: str | None = Field(default=None, max_length=160)
    device_type: str | None = Field(default=None, max_length=80)
    capability: str | None = Field(default=None, max_length=80)
    limit: int = Field(default=100, ge=1, le=100)


class GetDeviceStateInputV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    room_reference: str | None = Field(default=None, max_length=160)
    device_reference: str = Field(min_length=1, max_length=160)


class EmptyInputV1(BaseModel):
    model_config = ConfigDict(extra="forbid")


class GetPropertySummaryInputV1(EmptyInputV1):
    pass


class ListRoomsInputV1(EmptyInputV1):
    pass


class ListSchedulesInputV1(EmptyInputV1):
    pass


class ListScenesInputV1(EmptyInputV1):
    pass


class ListRecommendationsInputV1(EmptyInputV1):
    pass


class GetRecommendationExplanationInputV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    recommendation_reference: str = Field(min_length=1, max_length=160)


class ToolResultV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    api_version: str = "r15.2"
    tool: AssistantToolName
    outcome: str = Field(pattern=r"^[A-Za-z0-9_.-]{1,64}$")
    data: Any = None
    candidates: list[str] = Field(default_factory=list, max_length=10)
    message: str | None = Field(default=None, max_length=500)
    occurred_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    @field_validator("outcome")
    @classmethod
    def bounded_outcome(cls, value: str) -> str:
        allowed = {"SUCCESS", "AMBIGUOUS", "NOT_FOUND", "FORBIDDEN", "UNAVAILABLE",
                   "ASSISTANT_CONTEXT_EXPIRED", "ASSISTANT_CONTEXT_REQUIRED", "TOOL_TIMEOUT",
                   "TOOL_PROVIDER_ERROR", "TOOL_INVALID_RESPONSE", "TOOL_CALL_BUDGET_EXCEEDED"}
        if value not in allowed:
            raise ValueError("TOOL_OUTCOME_UNSUPPORTED")
        return value

    def sanitized(self) -> "ToolResultV1":
        """Keep only the owner-safe projection before graph presentation."""
        if not isinstance(self.data, (dict, list)):
            return self.model_copy(update={"data": None})
        allowed = {
            AssistantToolName.GET_PROPERTY_SUMMARY: {"displayName", "display_name", "timezone", "roomCount", "room_count", "deviceCount", "device_count"},
            AssistantToolName.LIST_ROOMS: {"reference", "displayName", "display_name", "type"},
            AssistantToolName.LIST_DEVICES: {"reference", "displayName", "display_name", "room", "deviceType", "device_type", "capabilities", "availability"},
            AssistantToolName.GET_DEVICE_STATE: {"device", "stateStatus", "state_status", "knownState", "known_state", "revision", "lastConfirmedAt", "last_confirmed_at"},
            AssistantToolName.LIST_SCHEDULES: {"name", "scene", "actionSummary", "action_summary", "localTime", "local_time", "timezone", "recurrence", "daysOfWeek", "days_of_week", "enabled"},
            AssistantToolName.LIST_SCENES: {"name", "description", "active", "actionCount", "action_count", "enabledActionCount", "enabled_action_count"},
            AssistantToolName.LIST_RECOMMENDATIONS: {"recommendationReference", "recommendation_reference", "reference", "type", "status", "device", "room", "suggestedAction", "suggested_action", "suggestedLocalTime", "suggested_local_time", "explanation"},
            AssistantToolName.GET_RECOMMENDATION_EXPLANATION: {
                "recommendationReference", "recommendation_reference", "recommendationType", "recommendation_type",
                "evidenceKind", "evidence_kind", "observedBehaviorSummary", "observed_behavior_summary",
                "localTimeWindow", "local_time_window", "distinctDayCount", "distinct_day_count",
                "occurrenceCount", "occurrence_count", "existingScheduleStatus", "existing_schedule_status",
                "decisionOutcome", "decision_outcome", "dataReadiness", "data_readiness",
                "timingSource", "timing_source", "explanationFactors", "evidence_factors", "factors",
                "limitations", "evidenceSource", "evidence_source", "generatedAt", "generated_at",
            },
        }[self.tool]
        def clean(value: Any, nested_allowed: set[str] | None = None) -> Any:
            if isinstance(value, list):
                return [clean(item, nested_allowed) for item in value[:100]]
            if isinstance(value, dict):
                result: dict[str, Any] = {}
                for key, item in value.items():
                    key_text = str(key)
                    permitted = nested_allowed if nested_allowed is not None else allowed
                    if key_text not in permitted:
                        continue
                    child_allowed = None
                    if key_text in {"knownState", "known_state"}:
                        child_allowed = {"power", "state", "temperature", "brightness", "position", "mode", "lock"}
                    elif key_text == "explanation":
                        child_allowed = {"observed_on_n_days", "usually_around_local_time", "time_dispersion_minutes", "occurrence_ratio", "recent_occurrences", "routine_persistence"}
                    result[key_text] = clean(item, child_allowed)
                return result
            if isinstance(value, str):
                return value[:500]
            if isinstance(value, (int, float, bool)) or value is None:
                return value
            return None
        return self.model_copy(update={"data": clean(self.data)})


class AssistantToolClient(Protocol):
    def call(self, tool: AssistantToolName, input_data: BaseModel, context: AssistantToolContextV1) -> ToolResultV1:
        ...


class ToolClientError(RuntimeError):
    def __init__(self, code: str, message: str = "Tool unavailable") -> None:
        # Error codes are safe diagnostics; never include response bodies or
        # credentials in the exception text.
        super().__init__(code)
        self.code = code


class ReadOnlySpringToolClient:
    """Bounded HTTP client for the private Spring read gateway.

    It sends only an opaque context and typed input.  The service token is
    held as SecretStr and is never included in repr/log/error messages.
    """

    def __init__(self, base_url: str, service_token: SecretStr, timeout_seconds: float = 5.0, http_client: Any | None = None) -> None:
        if not base_url or not base_url.startswith(("http://", "https://")):
            raise ValueError("AI_GATEWAY_BASE_URL_INVALID")
        if not service_token or not service_token.get_secret_value():
            raise ValueError("AI_SERVICE_TOKEN_MISSING")
        self.base_url = base_url.rstrip("/")
        self._token = service_token
        self.timeout_seconds = max(0.1, min(float(timeout_seconds), 30.0))
        self._http_client = http_client

    @classmethod
    def from_environment(cls) -> "ReadOnlySpringToolClient":
        """Build the client from deployment configuration without logging secrets."""
        import os
        base_url = os.getenv("CASAHOST_AI_GATEWAY_BASE_URL", "")
        raw_timeout = os.getenv("CASAHOST_AI_TOOL_TIMEOUT_SECONDS", "5")
        try:
            timeout = float(raw_timeout)
        except ValueError:
            timeout = 5.0
        return cls(base_url, SecretStr(os.getenv("CASAHOST_AI_SERVICE_TOKEN", "")), timeout)

    def call(self, tool: AssistantToolName, input_data: BaseModel, context: AssistantToolContextV1) -> ToolResultV1:
        tool = ToolRegistryV1.require(tool)
        if context.is_expired():
            return ToolResultV1(tool=tool, outcome="ASSISTANT_CONTEXT_EXPIRED", message="Assistant context expired")
        import httpx

        routes = {
            AssistantToolName.GET_PROPERTY_SUMMARY: "property-summary",
            AssistantToolName.LIST_ROOMS: "rooms",
            AssistantToolName.LIST_DEVICES: "devices",
            AssistantToolName.GET_DEVICE_STATE: "device-state",
            AssistantToolName.LIST_SCHEDULES: "schedules",
            AssistantToolName.LIST_SCENES: "scenes",
            AssistantToolName.LIST_RECOMMENDATIONS: "recommendations",
            AssistantToolName.GET_RECOMMENDATION_EXPLANATION: "recommendation-explanation",
        }
        payload = {"contextId": str(context.context_id)}
        if not isinstance(input_data, EmptyInputV1):
            payload["input"] = _camelize(input_data.model_dump(exclude_none=True))
        headers = {"Authorization": f"Bearer {self._token.get_secret_value()}", "Accept": "application/json"}
        inject_trace_context(headers)
        client = self._http_client or httpx
        try:
            response = client.post(
                f"{self.base_url}/internal/ai/v1/tools/{routes[tool]}",
                json=payload,
                headers=headers,
                timeout=self.timeout_seconds,
            )
            if response.status_code in (401, 403):
                outcome = "ASSISTANT_CONTEXT_EXPIRED" if response.status_code == 401 else "FORBIDDEN"
                return ToolResultV1(tool=tool, outcome=outcome, message="Authorized assistant data is unavailable")
            if response.status_code == 404:
                return ToolResultV1(tool=tool, outcome="NOT_FOUND", message="Requested data was not found")
            if response.status_code >= 500:
                return ToolResultV1(tool=tool, outcome="UNAVAILABLE", message="CASAHOST read service is unavailable")
            response.raise_for_status()
            body = response.json()
            return ToolResultV1.model_validate(body).sanitized()
        except ToolClientError:
            raise
        except (httpx.TimeoutException, TimeoutError) as error:
            raise ToolClientError("TOOL_TIMEOUT") from error
        except (ValueError, TypeError, KeyError) as error:
            raise ToolClientError("TOOL_INVALID_RESPONSE") from error
        except Exception as error:
            raise ToolClientError("TOOL_PROVIDER_ERROR") from error


class DeterministicToolClient:
    """TEST_ONLY provider used to validate graph routing without a backend."""

    def __init__(self, results: dict[AssistantToolName, ToolResultV1] | None = None) -> None:
        self.results = results or {}
        self.calls: list[tuple[AssistantToolName, dict[str, Any], UUID]] = []

    def call(self, tool: AssistantToolName, input_data: BaseModel, context: AssistantToolContextV1) -> ToolResultV1:
        return self.call_raw(tool, input_data, context).sanitized()

    def call_raw(self, tool: AssistantToolName, input_data: BaseModel, context: AssistantToolContextV1) -> ToolResultV1:
        """TEST_ONLY raw fixture access for scope validation.

        Production graph paths continue to receive ``sanitized()`` results;
        the semantic resolver uses this private fixture seam solely to reject
        deliberately injected foreign-property rows before matching.
        """
        tool = ToolRegistryV1.require(tool)
        if context.is_expired():
            return ToolResultV1(tool=tool, outcome="ASSISTANT_CONTEXT_EXPIRED", message="Assistant context expired")
        self.calls.append((tool, input_data.model_dump(exclude_none=True), context.context_id))
        result = self.results.get(tool)
        if result is None:
            return ToolResultV1(tool=tool, outcome="SUCCESS", data=[])
        return result.model_copy(update={"tool": tool})


class ToolRegistryV1:
    """Python-side allowlist. Mutation/URL/SQL/MQTT names cannot be routed."""

    allowed = frozenset(AssistantToolName)

    @classmethod
    def require(cls, tool: str | AssistantToolName) -> AssistantToolName:
        try:
            value = AssistantToolName(tool)
        except (ValueError, TypeError) as error:
            raise ToolClientError("UNKNOWN_ASSISTANT_TOOL") from error
        return value


__all__ = [
    "AssistantToolClient", "AssistantToolContextV1", "AssistantToolName", "DeterministicToolClient",
    "EmptyInputV1", "GetDeviceStateInputV1", "GetPropertySummaryInputV1", "GetRecommendationExplanationInputV1", "ListDevicesInputV1",
    "ListRecommendationsInputV1", "ListRoomsInputV1", "ListScenesInputV1", "ListSchedulesInputV1", "ReadOnlySpringToolClient",
    "ToolClientError", "ToolRegistryV1", "ToolResultV1",
]


def _camelize(value: Any) -> Any:
    if isinstance(value, list):
        return [_camelize(item) for item in value]
    if isinstance(value, dict):
        converted: dict[str, Any] = {}
        for key, item in value.items():
            parts = str(key).split("_")
            converted[parts[0] + "".join(part[:1].upper() + part[1:] for part in parts[1:])] = _camelize(item)
        return converted
    return value
