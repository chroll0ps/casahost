from __future__ import annotations

from dataclasses import asdict
from datetime import timedelta
from typing import Iterable

from casahost_ml.baseline.routine import BaselineConfig, _key, _minutes, circular_distance_minutes, detect_routines
from casahost_ml.schemas import ScheduleOpportunityEvent


def run_temporal_backtest(events: Iterable[ScheduleOpportunityEvent], config: BaselineConfig | None = None,
                          holdout_days: int = 7) -> dict:
    """Chronological persistence check, explicitly not recommendation acceptance."""
    ordered = sorted(events, key=lambda item: (item.local_datetime, item.dataset_event_id))
    if not ordered:
        return {"status": "INSUFFICIENT_DATA", "reason": "NO_ELIGIBLE_EVENTS", "acceptance_metrics": None}
    latest = max(item.local_date for item in ordered)
    cutoff = latest - timedelta(days=max(holdout_days - 1, 0))
    train = [item for item in ordered if item.local_date < cutoff]
    holdout = [item for item in ordered if item.local_date >= cutoff]
    baseline = detect_routines(train, config)
    persisted = 0
    for candidate in baseline.candidates:
        matching = [item for item in holdout if _key(item) == (
            candidate["property_id_pseudo"], candidate["room_id_pseudo"], candidate["device_id_pseudo"],
            candidate["capability"], candidate["normalized_action"], candidate["normalized_value"])]
        if matching and any(circular_distance_minutes(_minutes(item.local_time), _minutes(candidate["recommended_local_time"])) <= (config or BaselineConfig()).max_dispersion_minutes for item in matching):
            persisted += 1
    return {
        "status": "OK" if baseline.candidates else "INSUFFICIENT_DATA",
        "train_end_exclusive": cutoff.isoformat(),
        "train_event_count": len(train),
        "holdout_event_count": len(holdout),
        "train_candidate_count": len(baseline.candidates),
        "persisted_candidate_count": persisted,
        "routine_persistence_rate": round(persisted / len(baseline.candidates), 4) if baseline.candidates else None,
        "metric_name": "routine_persistence",
        "acceptance_metrics": None,
        "config": baseline.config or asdict(config or BaselineConfig()),
    }

