from __future__ import annotations

from datetime import date, datetime
from typing import Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator


ALLOWED_CAPABILITIES = {
    "TURN_ON", "TURN_OFF", "SET_BRIGHTNESS", "SET_TEMPERATURE", "SET_MODE",
    "SET_FAN_SPEED", "LOCK", "UNLOCK", "OPEN", "CLOSE", "SET_POSITION",
}
ALLOWED_NORMALIZED_ACTIONS = {
    "ON", "OFF", "LOCKED", "UNLOCKED", "OPEN", "CLOSED",
    "SET_BRIGHTNESS", "SET_TEMPERATURE", "SET_MODE", "SET_FAN_SPEED", "SET_POSITION",
}


class ScheduleOpportunityEvent(BaseModel):
    """Versioned, privacy-safe evidence row exported to Parquet."""

    model_config = ConfigDict(extra="forbid")

    dataset_event_id: str = Field(min_length=1, max_length=128)
    property_id_pseudo: str = Field(min_length=1, max_length=128)
    room_id_pseudo: Optional[str] = Field(default=None, max_length=128)
    device_id_pseudo: str = Field(min_length=1, max_length=128)
    device_type: str = Field(min_length=1, max_length=50)
    capability: str = Field(min_length=1, max_length=50)
    normalized_action: str = Field(min_length=1, max_length=50)
    normalized_value: Optional[str] = Field(default=None, max_length=100)
    requested_at_utc: datetime
    property_timezone: str = Field(min_length=1, max_length=64)
    local_datetime: datetime
    local_date: date
    local_time: str = Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$")
    local_hour: int = Field(ge=0, le=23)
    day_of_week: int = Field(ge=1, le=7)
    is_weekend: bool
    outcome: str = Field(min_length=1, max_length=20)
    origin: str = Field(min_length=1, max_length=30)
    data_environment: str = Field(min_length=1, max_length=20)
    physical_source: str = Field(min_length=1, max_length=24)

    @field_validator("requested_at_utc", "local_datetime")
    @classmethod
    def timezone_required(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("event timestamps must be timezone-aware")
        return value

    @field_validator("capability")
    @classmethod
    def supported_capability(cls, value: str) -> str:
        normalized = value.strip().upper()
        if normalized not in ALLOWED_CAPABILITIES:
            raise ValueError("unsupported capability")
        return normalized

    @field_validator("property_timezone")
    @classmethod
    def valid_iana_timezone(cls, value: str) -> str:
        value = value.strip()
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("property_timezone must be a valid IANA timezone")
        return value

    @field_validator("normalized_action")
    @classmethod
    def supported_action(cls, value: str) -> str:
        normalized = value.strip().upper()
        if normalized not in ALLOWED_NORMALIZED_ACTIONS:
            raise ValueError("unsupported normalized action")
        return normalized
