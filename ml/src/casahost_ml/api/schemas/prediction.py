from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from casahost_ml.models.encoding import FEATURE_NAMES


_FORBIDDEN = ("token", "password", "mqtt", "credential", "secret", "session", "pin", "jwt")


def _safe_context(value: dict[str, Any]) -> dict[str, Any]:
    if len(value) > 64:
        raise ValueError("feature context is too large")
    for key in value:
        lowered = str(key).lower()
        if any(part in lowered for part in _FORBIDDEN):
            raise ValueError("feature context contains a prohibited field")
        if key not in set(FEATURE_NAMES) | {"property_id_pseudo", "feature_row_id", "observation_cutoff_utc"}:
            raise ValueError(f"unsupported feature field: {key}")
    return value


class NextActionInferenceRequestV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    feature_context: dict[str, Any] = Field(default_factory=dict)
    parameter_available: bool = False
    deterministic_timing_valid: bool = False

    @field_validator("feature_context")
    @classmethod
    def validate_context(cls, value: dict[str, Any]) -> dict[str, Any]:
        return _safe_context(value)


class NextActionInferenceResponseV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    property_id_pseudo: str
    prediction_id: str
    observation_cutoff_utc: datetime
    predicted_action: dict[str, Any] | None = None
    class_rank: int | None = None
    model_score: float | None = None
    calibrated_probability: float | None = None
    prediction_decision: str
    expected_minutes_until_action: float | None = None
    timing_source: str = "NOT_AVAILABLE"
    timing_error_window: str | None = None
    parameter_status: str = "DATA_NOT_READY"
    model_version: str
    feature_version: str
    generated_at: datetime
    abstention_reason: str | None = None
    request_id: str
