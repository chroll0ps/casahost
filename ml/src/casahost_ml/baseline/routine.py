from __future__ import annotations

from collections import defaultdict
from dataclasses import asdict, dataclass
from datetime import timedelta
from typing import Iterable

from casahost_ml.schemas import ScheduleOpportunityEvent


@dataclass(frozen=True)
class BaselineConfig:
    """Safe development defaults; they are not production-optimized."""

    min_distinct_days: int = 3
    min_occurrences: int = 3
    max_dispersion_minutes: float = 20.0
    min_occurrence_ratio: float = 0.6
    observation_window_days: int = 30
    validation_mode: str = "PRODUCTION"
    allowed_data_environments: tuple[str, ...] | None = None

    def __post_init__(self) -> None:
        if self.min_distinct_days < 1 or self.min_occurrences < 1:
            raise ValueError("minimum evidence counts must be positive")
        if self.max_dispersion_minutes < 0 or self.max_dispersion_minutes > 720:
            raise ValueError("dispersion must be between 0 and 720 minutes")
        if not 0 < self.min_occurrence_ratio <= 1:
            raise ValueError("occurrence ratio must be in (0, 1]")
        if self.observation_window_days < 1:
            raise ValueError("observation window must be positive")
        if self.validation_mode not in {"PRODUCTION", "CONTROLLED_VALIDATION", "CONTROLLED_VALIDATION_LEGACY", "OWNER_BEHAVIOR_VALIDATION"}:
            raise ValueError("unsupported validation mode")
        expected = ("PRODUCTION",) if self.validation_mode == "PRODUCTION" else ("DEVELOPMENT",)
        if self.allowed_data_environments is None:
            object.__setattr__(self, "allowed_data_environments", expected)
        elif tuple(self.allowed_data_environments) != expected:
            raise ValueError("validation mode and allowed environments must agree")
        if self.validation_mode == "OWNER_BEHAVIOR_VALIDATION":
            return


@dataclass(frozen=True)
class BaselineResult:
    status: str
    candidates: list[dict]
    abstention_reason: str | None = None
    config: dict | None = None


def circular_distance_minutes(left: float, right: float) -> float:
    """Shortest distance on a 24-hour clock (e.g. 23:58 and 00:03 = 5)."""
    return abs((left - right + 720.0) % 1440.0 - 720.0)


def _minutes(local_time: str) -> float:
    parts = local_time.split(":")
    return int(parts[0]) * 60 + int(parts[1]) + (int(parts[2]) / 60 if len(parts) > 2 else 0)


def _circular_medoid(values: list[float]) -> float:
    # A medoid is robust, deterministic, and avoids a false average near midnight.
    return min(values, key=lambda candidate: (sum(circular_distance_minutes(candidate, other) for other in values), candidate))


def _local_window(events: list[ScheduleOpportunityEvent], config: BaselineConfig) -> list[ScheduleOpportunityEvent]:
    if not events:
        return []
    latest = max(item.local_date for item in events)
    earliest = latest - timedelta(days=max(config.observation_window_days - 1, 0))
    return [item for item in events if earliest <= item.local_date <= latest]


def _key(event: ScheduleOpportunityEvent) -> tuple:
    return (event.property_id_pseudo, event.room_id_pseudo, event.device_id_pseudo,
            event.capability, event.normalized_action, event.normalized_value)


def detect_routines(events: Iterable[ScheduleOpportunityEvent], config: BaselineConfig | None = None) -> BaselineResult:
    config = config or BaselineConfig()
    selected = _local_window(list(events), config)
    if not selected:
        return BaselineResult("INSUFFICIENT_DATA", [], "NO_ELIGIBLE_EVENTS", asdict(config))

    groups: dict[tuple, list[ScheduleOpportunityEvent]] = defaultdict(list)
    for event in selected:
        # The detector is defensive even when extraction already applied these filters.
        if event.origin != "DIRECT_MANUAL_OWNER" or event.outcome != "SUCCESS":
            continue
        allowed_sources = ("REAL_CONTROLLER",) if config.validation_mode != "OWNER_BEHAVIOR_VALIDATION" else ("REAL_CONTROLLER", "SIMULATOR")
        if event.data_environment not in config.allowed_data_environments or event.physical_source not in allowed_sources:
            continue
        groups[_key(event)].append(event)

    candidates: list[dict] = []
    rejection_reasons: list[str] = []
    for key, group in sorted(groups.items(), key=lambda item: item[0]):
        if len({item.property_timezone for item in group}) != 1:
            rejection_reasons.append("INCONSISTENT_TIMEZONE")
            continue
        dates = sorted({item.local_date for item in group})
        if len(dates) < config.min_distinct_days or len(group) < config.min_occurrences:
            rejection_reasons.append("TOO_FEW_DISTINCT_DAYS")
            continue
        time_values = [_minutes(item.local_time) for item in group]
        center = _circular_medoid(time_values)
        deviations = [circular_distance_minutes(value, center) for value in time_values]
        dispersion = max(deviations) if deviations else 0.0
        if dispersion > config.max_dispersion_minutes:
            rejection_reasons.append("NO_STABLE_TIME_PATTERN")
            continue
        occurrence_ratio = len(dates) / max((max(dates) - min(dates)).days + 1, 1)
        if occurrence_ratio < config.min_occurrence_ratio:
            rejection_reasons.append("INSUFFICIENT_FREQUENCY")
            continue
        property_id, room_id, device_id, capability, action, value = key
        hh, mm = divmod(round(center), 60)
        hh %= 24
        recommended = f"{hh:02d}:{mm:02d}"
        strength = round(min(1.0, (len(dates) / max(config.min_distinct_days, 1)) *
                             (1.0 - min(dispersion / 1440.0, 1.0))), 4)
        candidates.append({
            "candidate_key": "|".join(str(part) for part in key),
            "property_id_pseudo": property_id,
            "room_id_pseudo": room_id,
            "device_id_pseudo": device_id,
            "capability": capability,
            "normalized_action": action,
            "normalized_value": value,
            "recommended_local_time": recommended,
            "property_timezone": group[0].property_timezone,
            "validation_mode": config.validation_mode,
            "evidence_distinct_days": len(dates),
            "evidence_dates": [item.isoformat() for item in dates],
            "observation_window_start": min(dates).isoformat(),
            "observation_window_end": max(dates).isoformat(),
            "occurrence_count": len(group),
            "occurrence_ratio": round(occurrence_ratio, 4),
            "time_dispersion_minutes": round(dispersion, 3),
            "routine_strength": strength,
            "eligibility_state": "ELIGIBLE",
            "abstention_reason": None,
            "evidence": {"action": action, "value": value, "approximate_local_time": recommended,
                         "distinct_dates": [item.isoformat() for item in dates], "window_days": config.observation_window_days},
        })
    if not candidates:
        return BaselineResult("INSUFFICIENT_DATA", [], sorted(set(rejection_reasons))[-1] if rejection_reasons else "NO_ELIGIBLE_EVENTS", asdict(config))
    return BaselineResult("OK", candidates, None, asdict(config))
