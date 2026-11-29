from __future__ import annotations

from typing import Iterable

from casahost_ml.baseline.routine import BaselineConfig, detect_routines
from casahost_ml.schemas import ScheduleOpportunityEvent


def parameter_sweep(events: Iterable[ScheduleOpportunityEvent], configs: Iterable[BaselineConfig]) -> list[dict]:
    """Return descriptive sensitivity results; never optimizes for candidate count."""
    rows = list(events)
    results = []
    for config in configs:
        result = detect_routines(rows, config)
        results.append({
            "config": result.config,
            "status": result.status,
            "candidate_count": len(result.candidates),
            "stable_candidate_count": sum(item["eligibility_state"] == "ELIGIBLE" for item in result.candidates),
            "abstention_reason": result.abstention_reason,
        })
    return results


def development_sweep_configs(validation_mode: str = "PRODUCTION") -> list[BaselineConfig]:
    environments = ("PRODUCTION",) if validation_mode == "PRODUCTION" else ("DEVELOPMENT",)
    return [
        BaselineConfig(min_distinct_days=days, max_dispersion_minutes=dispersion,
                       min_occurrence_ratio=ratio, validation_mode=validation_mode,
                       allowed_data_environments=environments)
        for days, dispersion, ratio in ((3, 15, 0.6), (3, 20, 0.6), (5, 20, 0.7), (7, 30, 0.7))
    ]
