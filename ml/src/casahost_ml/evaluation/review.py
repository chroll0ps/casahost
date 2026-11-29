from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class CandidateReview(BaseModel):
    """Privacy-safe human review record; no Owner identity is collected."""

    model_config = ConfigDict(extra="forbid")

    candidate_key: str = Field(min_length=1, max_length=512)
    validation_mode: Literal["PRODUCTION", "CONTROLLED_VALIDATION", "CONTROLLED_VALIDATION_LEGACY", "OWNER_BEHAVIOR_VALIDATION"]
    manual_behavior_confirmed: bool | None = None
    human_correctness: Literal["PASS", "FAIL", "PENDING"] = "PENDING"
    duplicate_schedule_status: Literal["UNKNOWN", "NONE", "ALREADY_AUTOMATED"] = "UNKNOWN"
    time_sensible: bool | None = None
    reviewer_note: str | None = Field(default=None, max_length=500)
    reviewed_at_utc: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    @classmethod
    def from_candidate(cls, candidate: dict) -> "CandidateReview":
        return cls(candidate_key=candidate["candidate_key"],
                   validation_mode=candidate.get("validation_mode", "PRODUCTION"))
