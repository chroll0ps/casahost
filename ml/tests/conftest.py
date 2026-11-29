from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import pytest

from casahost_ml.schemas import ScheduleOpportunityEvent


@pytest.fixture
def event_factory():
    def make(day: int, minute: int = 19 * 60, *, device: str = "dev-1", action: str = "ON",
             origin: str = "DIRECT_MANUAL_OWNER", outcome: str = "SUCCESS",
             environment: str = "PRODUCTION", source: str = "REAL_CONTROLLER",
             timezone_name: str = "Africa/Casablanca"):
        local = datetime(2026, 1, 1 + day, minute // 60, minute % 60, tzinfo=ZoneInfo(timezone_name))
        utc = local.astimezone(timezone.utc)
        return ScheduleOpportunityEvent(
            dataset_event_id=f"event-{device}-{day}-{minute}", property_id_pseudo="pro-property",
            room_id_pseudo="roo-bedroom", device_id_pseudo=f"dev-{device}", device_type="LIGHT",
            capability="TURN_ON" if action == "ON" else "TURN_OFF", normalized_action=action,
            normalized_value=action, requested_at_utc=utc, property_timezone=timezone_name,
            local_datetime=local, local_date=local.date(), local_time=local.strftime("%H:%M:%S"),
            local_hour=local.hour, day_of_week=local.isoweekday(), is_weekend=local.isoweekday() >= 6,
            outcome=outcome, origin=origin, data_environment=environment, physical_source=source,
        )
    return make
