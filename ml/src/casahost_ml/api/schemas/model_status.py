from __future__ import annotations

from pydantic import BaseModel, ConfigDict


class ModelComponentStatusV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    component: str
    status: str
    model_version: str | None = None
    feature_version: str | None = None
    taxonomy_version: str | None = None


class ModelStatusResponseV1(BaseModel):
    model_config = ConfigDict(extra="forbid")

    property_id_pseudo: str
    components: list[ModelComponentStatusV1]
    request_id: str
