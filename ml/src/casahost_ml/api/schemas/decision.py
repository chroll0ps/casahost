from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from casahost_ml.decision.engine import CapabilityPolicy, DecisionType, PersonalizedDecisionV1


class PersonalizedDecisionRequestV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision_type: DecisionType
    intelligence: dict[str, Any]
    source_type: str = Field(min_length=1)
    source_model_family: str = Field(min_length=1)
    source_model_version: str = Field(min_length=1)
    source_component_status: str = Field(min_length=1)
    source_feature_version: str | None = None
    evidence_quality: str = "UNKNOWN"
    deterministic: bool = False
    equivalent_schedule_exists: bool = False
    equivalent_recommendation_exists: bool = False
    cooldown_active: bool = False
    feedback_status: str | None = None
    capability_policies: dict[str, CapabilityPolicy] = Field(default_factory=dict)
    timing_component_status: str = "NOT_AVAILABLE"
    deterministic_timing_valid: bool = False
    parameter_available: bool = False
    expires_after_minutes: int | None = Field(default=None, ge=1)

    @field_validator("intelligence")
    @classmethod
    def validate_intelligence(cls, value: dict[str, Any]) -> dict[str, Any]:
        if len(value) > 64:
            raise ValueError("intelligence is too large")
        prohibited = ("token", "password", "secret", "credential", "jwt", "session", "pin")
        if any(any(part in str(key).lower() for part in prohibited) for key in value):
            raise ValueError("intelligence contains a prohibited field")
        return value


class PersonalizedDecisionResponseV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    result: PersonalizedDecisionV1
    request_id: str
