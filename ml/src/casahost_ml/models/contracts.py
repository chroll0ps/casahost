from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class PredictionDecision(str, Enum):
    PREDICT = "PREDICT"
    ABSTAIN = "ABSTAIN"


class PredictedAction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    device_id_pseudo: str = Field(min_length=1)
    device_type: str = Field(min_length=1)
    capability: str = Field(min_length=1)
    normalized_action: str = Field(min_length=1)
    normalized_value: Optional[str] = None


class NextActionPredictionV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    property_id_pseudo: str = Field(min_length=1)
    prediction_id: str = Field(min_length=1)
    observation_cutoff_utc: datetime
    predicted_action: PredictedAction | None = None
    class_rank: int | None = Field(default=None, ge=1)
    model_score: float | None = None
    calibrated_probability: float | None = Field(default=None, ge=0, le=1)
    prediction_decision: PredictionDecision
    expected_minutes_until_action: float | None = Field(default=None, ge=0)
    timing_error_window: str | None = None
    model_version: str
    feature_version: str
    generated_at: datetime
    abstention_reason: str | None = None

    @field_validator("observation_cutoff_utc", "generated_at")
    @classmethod
    def aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("prediction timestamps must be timezone-aware")
        return value


class ParameterPrediction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    parameter_semantics: str
    value: str | None = None
    model_version: str | None = None
    decision: PredictionDecision
    abstention_reason: str | None = None


class TimingPrediction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    minutes_until_next_action: float | None = Field(default=None, ge=0)
    error_window: str | None = None
    model_version: str | None = None
    decision: PredictionDecision
    abstention_reason: str | None = None


class HierarchicalNextActionPredictionV1(BaseModel):
    """R5.1 contract: action, parameter, and timing are independent outputs."""

    model_config = ConfigDict(extra="forbid")

    property_id_pseudo: str = Field(min_length=1)
    prediction_id: str = Field(min_length=1)
    observation_cutoff_utc: datetime
    action_prediction: PredictedAction | None = None
    parameter_prediction: ParameterPrediction | None = None
    timing_prediction: TimingPrediction | None = None
    prediction_decision: PredictionDecision
    model_versions: dict[str, str] = Field(default_factory=dict)
    feature_version: str
    target_taxonomy_version: str
    generated_at: datetime
    abstention_reason: str | None = None

    @field_validator("observation_cutoff_utc", "generated_at")
    @classmethod
    def aware_hierarchical(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("prediction timestamps must be timezone-aware")
        return value


# Friendly aliases for consumers that refer to the contract as V2 or simply
# the hierarchical contract.  The wire shape remains versioned above.
NextActionPredictionV2 = HierarchicalNextActionPredictionV1
HierarchicalPredictionContract = HierarchicalNextActionPredictionV1
