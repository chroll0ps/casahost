from __future__ import annotations

"""Per-property closure evaluation for the Owner-attested research snapshot."""

from collections import Counter, defaultdict
from datetime import date
from typing import Any, Iterable, Mapping

from casahost_ml.baseline.routine import BaselineConfig, detect_routines
from casahost_ml.evaluation.backtest import run_temporal_backtest
from casahost_ml.evaluation.readiness import ReadinessConfig, assess_readiness
from casahost_ml.schemas import ScheduleOpportunityEvent


def _date_window(events: list[ScheduleOpportunityEvent]) -> dict[str, str | None]:
    if not events:
        return {"start": None, "end": None}
    dates = [event.local_date for event in events]
    return {"start": min(dates).isoformat(), "end": max(dates).isoformat()}


def evaluate_per_property(
    events: Iterable[ScheduleOpportunityEvent],
    config: BaselineConfig | None = None,
    *,
    holdout_days: int = 7,
) -> dict[str, Any]:
    """Run baseline and chronological evaluation independently per property.

    No detector receives events from another property.  The aggregate values
    are sums of isolated property results and are not a pooled model score.
    """
    baseline_config = config or BaselineConfig(
        validation_mode="OWNER_BEHAVIOR_VALIDATION",
        allowed_data_environments=("DEVELOPMENT",),
    )
    grouped: dict[str, list[ScheduleOpportunityEvent]] = defaultdict(list)
    for event in events:
        grouped[event.property_id_pseudo].append(event)

    per_property: dict[str, dict[str, Any]] = {}
    abstention_reasons: Counter[str] = Counter()
    candidate_count = 0
    persisted_count = 0
    eligible_candidate_count = 0
    history_dates: list[date] = []
    holdout_windows: list[dict[str, str | None]] = []

    for property_id in sorted(grouped):
        property_events = sorted(
            grouped[property_id],
            key=lambda event: (event.local_datetime, event.dataset_event_id),
        )
        baseline = detect_routines(property_events, baseline_config)
        chronological = run_temporal_backtest(
            property_events, baseline_config, holdout_days=holdout_days,
        )
        readiness = assess_readiness(
            property_events,
            baseline_config,
            ReadinessConfig(min_properties=1),
        )
        property_abstention = baseline.abstention_reason if not baseline.candidates else None
        if property_abstention:
            abstention_reasons[property_abstention] += 1
        property_persisted = int(chronological.get("persisted_candidate_count", 0) or 0)
        property_eligible = int(chronological.get("train_candidate_count", 0) or 0)
        candidate_count += len(baseline.candidates)
        eligible_candidate_count += property_eligible
        persisted_count += property_persisted
        history_dates.extend(event.local_date for event in property_events)
        holdout_windows.append({
            "start": chronological.get("train_end_exclusive"),
            "end": _date_window(property_events)["end"],
        })
        per_property[property_id] = {
            "property_id_pseudo": property_id,
            "event_count": len(property_events),
            "history_window": _date_window(property_events),
            "baseline_status": baseline.status,
            "candidate_count": len(baseline.candidates),
            "routine_count": len(baseline.candidates),
            "abstention_count": 1 if property_abstention else 0,
            "abstention_reason": property_abstention,
            "candidates": baseline.candidates,
            "chronological": {
                "history_window": _date_window(property_events),
                "holdout_window": {
                    "start": chronological.get("train_end_exclusive"),
                    "end": _date_window(property_events)["end"],
                },
                "eligible_candidates": property_eligible,
                "persisted_candidates": property_persisted,
                "non_persisted_candidates": max(property_eligible - property_persisted, 0),
                "abstentions": 1 if chronological.get("status") == "INSUFFICIENT_DATA" else 0,
                "raw": chronological,
            },
            "readiness": readiness,
        }

    total_events = sum(len(items) for items in grouped.values())
    per_property_ready = any(
        item["readiness"].get("status") == "READY_FOR_MODEL_V1_OFFLINE"
        for item in per_property.values()
    )
    return {
        "property_count": len(per_property),
        "event_count": total_events,
        "baseline": {
            "candidate_count": candidate_count,
            "routine_count": candidate_count,
            "abstention_count": sum(
                int(item["abstention_count"]) for item in per_property.values()
            ),
            "abstention_reasons": dict(sorted(abstention_reasons.items())),
            "per_property": per_property,
            "config": baseline_config.__dict__,
        },
        "chronological_evaluation": {
            "history_window": {
                "start": min(history_dates).isoformat() if history_dates else None,
                "end": max(history_dates).isoformat() if history_dates else None,
            },
            "holdout_window": {
                "start": min(
                    (window["start"] for window in holdout_windows if window["start"]),
                    default=None,
                ),
                "end": max(
                    (window["end"] for window in holdout_windows if window["end"]),
                    default=None,
                ),
            },
            "eligible_candidates": eligible_candidate_count,
            "persisted_candidates": persisted_count,
            "non_persisted_candidates": max(eligible_candidate_count - persisted_count, 0),
            "abstentions": sum(
                1 for item in per_property.values()
                if item["chronological"]["abstentions"]
            ),
            "per_property": {
                property_id: item["chronological"]
                for property_id, item in per_property.items()
            },
            "random_split": False,
        },
        "readiness": {
            "approved_data_pipeline": "READY" if total_events else "NOT_READY",
            "baseline_evaluation": "READY" if per_property else "NOT_READY",
            "PER_PROPERTY_MODEL_READINESS": "READY" if per_property_ready else "NOT_READY",
            "per_property": {
                property_id: item["readiness"]
                for property_id, item in per_property.items()
            },
        },
    }
