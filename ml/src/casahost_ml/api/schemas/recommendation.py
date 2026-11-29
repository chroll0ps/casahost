from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .prediction import _FORBIDDEN


class ScheduleOpportunityInferenceRequestV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    candidate: dict[str, Any] | None = None
    equivalent_schedule_exists: bool = False
    equivalent_recommendation_exists: bool = False
    cooldown_active: bool = False

    @field_validator("candidate")
    @classmethod
    def validate_candidate(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        if value is None:
            return None
        if len(value) > 64:
            raise ValueError("candidate is too large")
        for key in value:
            if any(part in str(key).lower() for part in _FORBIDDEN):
                raise ValueError("candidate contains a prohibited field")
        return value


class ScheduleOpportunityInferenceResponseV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    property_id_pseudo: str
    status: str
    recommendations: list[dict[str, Any]] = Field(default_factory=list)
    reason: str | None = None
    request_id: str
