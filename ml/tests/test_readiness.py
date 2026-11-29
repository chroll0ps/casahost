from casahost_ml.baseline.routine import BaselineConfig
from casahost_ml.evaluation.readiness import ReadinessConfig, assess_readiness


def test_empty_runtime_is_not_model_ready():
    report = assess_readiness([])
    assert report["status"] == "INSUFFICIENT_DATA"
    assert report["eligible_events"] == 0
    assert report["chronological_holdout_available"] is False


def test_readiness_gate_reports_collection_in_progress(event_factory):
    report = assess_readiness([event_factory(day) for day in range(5)])
    assert report["status"] == "DATA_COLLECTION_IN_PROGRESS"
    assert report["candidate_count"] == 1
    assert report["PER_PROPERTY_MODEL_READINESS"] == "NOT_READY"
    assert report["gates"]["min_distinct_days"] == "FAIL: 5/14"
    assert report["gates"]["min_eligible_events"] == "FAIL: 5/30"


def test_three_stable_property_routines_with_all_frozen_gates_are_ready(event_factory):
    events = []
    for index, device in enumerate(("dev-a", "dev-b", "dev-c")):
        events.extend(
            event_factory(day, 19 * 60, device=device, action="ON", environment="DEVELOPMENT", source="SIMULATOR")
            for day in range(15)
        )
    # Twenty-one irregular OFF actions provide non-routine evidence without
    # changing the three stable ON action keys above.
    for day in range(21):
        events.append(event_factory(day, 6 * 60 + (day * 37) % 180, device="dev-a", action="OFF", environment="DEVELOPMENT", source="SIMULATOR"))
    report = assess_readiness(
        events,
        BaselineConfig(
            validation_mode="OWNER_BEHAVIOR_VALIDATION",
            allowed_data_environments=("DEVELOPMENT",),
        ),
        ReadinessConfig(min_properties=1),
    )
    assert report["status"] == "READY_FOR_MODEL_V1_OFFLINE"
    assert report["PER_PROPERTY_MODEL_READINESS"] == "READY"
    assert report["lifecycle_status"] == "PER_PROPERTY_MODEL_READY"
    assert all(value == "PASS" for value in report["gates"].values())
