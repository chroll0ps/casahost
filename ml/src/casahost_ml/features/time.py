from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo


def local_time_features(requested_at_utc: datetime, property_timezone: str) -> dict:
    """Convert one UTC instant to property-local, DST-aware routine features."""
    if requested_at_utc.tzinfo is None or requested_at_utc.utcoffset() is None:
        raise ValueError("requested_at_utc must be timezone-aware")
    local = requested_at_utc.astimezone(ZoneInfo(property_timezone))
    return {
        "local_datetime": local,
        "local_date": local.date(),
        "local_time": local.strftime("%H:%M:%S"),
        "local_hour": local.hour,
        "day_of_week": local.isoweekday(),
        "is_weekend": local.isoweekday() >= 6,
    }
