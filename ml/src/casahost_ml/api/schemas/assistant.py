from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class SemanticPlanRequestV1(BaseModel):
    """Bounded, property-scoped input for semantic interpretation."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=4000)
    conversation_id: str | None = Field(default=None, max_length=160)
    language: str = Field(default="UNKNOWN", max_length=32)
    context: dict[str, str] = Field(default_factory=dict, max_length=20)
    referents: list[str] = Field(default_factory=list, max_length=20)
