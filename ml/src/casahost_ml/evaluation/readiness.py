from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import timedelta
from collections import defaultdict
from typing import Iterable

from casahost_ml.baseline.routine import BaselineConfig, detect_routines
from casahost_ml.schemas import ScheduleOpportunityEvent


@dataclass(frozen=True)
class ReadinessConfig:
    """Preliminary review gates, deliberately configurable rather than frozen."""

    min_eligible_events: int = 30
    min_distinct_days: int = 14
    # Per-property readiness is scoped to one property; generalized
    # multi-property models are a later phase.
    min_properties: int = 1
    min_devices: int = 3
    min_routine_examples: int = 3
    min_non_routine_events: int = 10
    holdout_days: int = 7

    def __post_init__(self) -> None:
        if any(value < 1 for value in (self.min_eligible_events, self.min_distinct_days,
                                       self.min_properties, self.min_devices,
                                       self.min_routine_examples, self.min_non_routine_events,
                                       self.holdout_days)):
            raise ValueError("readiness gates must be positive")


def assess_readiness(events: Iterable[ScheduleOpportunityEvent], baseline_config: BaselineConfig | None = None,
                     readiness_config: ReadinessConfig | None = None) -> dict:
    rows = list(events)
    baseline_config = baseline_config or BaselineConfig()
    readiness_config = readiness_config or ReadinessConfig()
    dates = {event.local_date for event in rows}
    properties = {event.property_id_pseudo for event in rows}
    devices = {event.device_id_pseudo for event in rows}
    baseline = detect_routines(rows, baseline_config)
    owner_validation = baseline_config.validation_mode == "OWNER_BEHAVIOR_VALIDATION"
    action_groups: dict[tuple[str, str | None, str, str, str, str | None], list[ScheduleOpportunityEvent]] = defaultdict(list)
    for event in rows:
        action_groups[(
            event.property_id_pseudo, event.room_id_pseudo, event.device_id_pseudo,
            event.capability, event.normalized_action, event.normalized_value,
        )].append(event)
    repeated_action_diagnostics: list[dict[str, object]] = []
    for key, group in action_groups.items():
        distinct_days = len({event.local_date for event in group})
        times = sorted(
            event.local_datetime.hour * 60
            + event.local_datetime.minute
            + event.local_datetime.second / 60
            for event in group
        )
        center = times[len(times) // 2] if times else None
        dispersion = max((abs(value - center) for value in times), default=0.0) if center is not None else None
        repeated_action_diagnostics.append({
            "property_id_pseudo": key[0],
            "room_id_pseudo": key[1],
            "device_id_pseudo": key[2],
            "capability": key[3],
            "normalized_action": key[4],
            "normalized_value": key[5],
            "occurrence_count": len(group),
            "distinct_local_days": distinct_days,
            "representative_local_time": (
                f"{int(center // 60):02d}:{int(round(center % 60)) % 60:02d}"
                if center is not None else None
            ),
            "time_dispersion_minutes": round(dispersion, 3) if dispersion is not None else None,
            "distance_to_min_distinct_days": max(readiness_config.min_distinct_days - distinct_days, 0),
            "distance_to_min_occurrences": max(baseline_config.min_occurrences - len(group), 0),
            "distance_to_max_dispersion_minutes": round(
                max((dispersion or 0) - baseline_config.max_dispersion_minutes, 0), 3
            ),
        })
    repeated_action_diagnostics.sort(
        key=lambda item: (
            -int(item["distinct_local_days"]),
            -int(item["occurrence_count"]),
            str(item["device_id_pseudo"]),
        )
    )
    gates: dict[str, str] = {}
    non_routine_events = 0
    if rows:
        earliest, latest = min(dates), max(dates)
        chronological_holdout = latest - earliest >= timedelta(days=readiness_config.holdout_days)
    else:
        earliest = latest = None
        chronological_holdout = False
    if not rows:
        status = "INSUFFICIENT_OWNER_BEHAVIOR_DATA" if owner_validation else "INSUFFICIENT_DATA"
        reason = "NO_ELIGIBLE_EVENTS"
    else:
        non_routine_events = len(rows) - sum(item["occurrence_count"] for item in baseline.candidates)
        gate_values = {
            "min_devices": (len(devices), readiness_config.min_devices),
            "min_distinct_days": (len(dates), readiness_config.min_distinct_days),
            "min_eligible_events": (len(rows), readiness_config.min_eligible_events),
            "min_non_routine_events": (non_routine_events, readiness_config.min_non_routine_events),
            "min_routine_examples": (len(baseline.candidates), readiness_config.min_routine_examples),
        }
        gates = {
            name: "PASS" if observed >= required else f"FAIL: {observed}/{required}"
            for name, (observed, required) in gate_values.items()
        }
        gates["min_properties"] = (
            "PASS" if len(properties) >= readiness_config.min_properties
            else f"FAIL: {len(properties)}/{readiness_config.min_properties}"
        )
        gates["chronological_holdout"] = "PASS" if chronological_holdout else "FAIL"
        if all(value == "PASS" for value in gates.values()):
            status = "READY_FOR_MODEL_V1_OFFLINE" if owner_validation else "READY_FOR_MODEL_V1"
            reason = None
        else:
            status = "INSUFFICIENT_OWNER_BEHAVIOR_DATA" if owner_validation else "DATA_COLLECTION_IN_PROGRESS"
            reason = "GATES_NOT_MET"
    return {
        "eligible_events": len(rows),
        "distinct_days": len(dates),
        "properties": len(properties),
        "devices": len(devices),
        "candidate_count": len(baseline.candidates),
        "stable_candidate_count": len(baseline.candidates),
        "non_routine_event_count": non_routine_events,
        "routine_persistence_available": chronological_holdout,
        "chronological_holdout_available": chronological_holdout,
        "earliest_local_date": earliest.isoformat() if earliest else None,
        "latest_local_date": latest.isoformat() if latest else None,
        "status": status,
        "reason": reason,
        "production_ready": False,
        "baseline_evaluation_available": bool(rows),
        "lifecycle_status": (
            "NO_DATA" if not rows else
            "PER_PROPERTY_MODEL_READY" if status in {"READY_FOR_MODEL_V1_OFFLINE", "READY_FOR_MODEL_V1"} else
            "BASELINE_READY" if baseline.candidates else "COLLECTING"
        ),
        "gates": gates,
        "PER_PROPERTY_MODEL_READINESS": "READY" if status in {"READY_FOR_MODEL_V1_OFFLINE", "READY_FOR_MODEL_V1"} else "NOT_READY",
        "readiness_diagnostics": {
            "top_repeated_action_keys": repeated_action_diagnostics[:20],
            "thresholds_are_frozen": True,
        },
        "baseline_config": baseline.config,
        "readiness_config": asdict(readiness_config),
    }
