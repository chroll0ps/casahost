from casahost_ml.baseline.routine import BaselineConfig
from casahost_ml.evaluation.backtest import run_temporal_backtest


def test_backtest_is_chronological_and_does_not_claim_acceptance(event_factory):
    events = [event_factory(day, 19 * 60) for day in range(10)]
    report = run_temporal_backtest(events, BaselineConfig(min_distinct_days=3, min_occurrences=3), holdout_days=3)
    assert report["metric_name"] == "routine_persistence"
    assert report["acceptance_metrics"] is None
    assert report["train_end_exclusive"]

