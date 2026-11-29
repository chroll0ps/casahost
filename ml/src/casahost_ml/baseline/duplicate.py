from __future__ import annotations

from dataclasses import dataclass

from casahost_ml.baseline.routine import circular_distance_minutes


@dataclass(frozen=True)
class ScheduleTruth:
    property_id_pseudo: str
    device_id_pseudo: str
    normalized_action: str
    normalized_value: str | None
    local_time: str
    timezone: str
    enabled: bool = True
    deleted: bool = False
    recurrence: str | None = None


def _time(value: str) -> float:
    hour, minute, *_ = value.split(":")
    return int(hour) * 60 + int(minute)


def mark_already_automated(candidates: list[dict], schedules: list[ScheduleTruth], time_tolerance_minutes: float = 5.0) -> list[dict]:
    """Offline duplicate check specification; does not query or mutate Spring."""
    output = []
    for candidate in candidates:
        duplicate = any(
            schedule.enabled and not schedule.deleted
            and schedule.property_id_pseudo == candidate["property_id_pseudo"]
            and schedule.device_id_pseudo == candidate["device_id_pseudo"]
            and schedule.normalized_action == candidate["normalized_action"]
            and schedule.normalized_value == candidate.get("normalized_value")
            and schedule.timezone == candidate["property_timezone"]
            and circular_distance_minutes(_time(schedule.local_time), _time(candidate["recommended_local_time"])) <= time_tolerance_minutes
            for schedule in schedules
        )
        item = dict(candidate)
        if duplicate:
            item["eligibility_state"] = "ALREADY_AUTOMATED"
            item["abstention_reason"] = "EQUIVALENT_ACTIVE_SCHEDULE"
        output.append(item)
    return output

