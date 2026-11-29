from casahost_ml.baseline.duplicate import ScheduleTruth, mark_already_automated
from casahost_ml.baseline.routine import BaselineConfig, circular_distance_minutes, detect_routines


def test_repeated_manual_action_is_candidate(event_factory):
    result = detect_routines([event_factory(day, 19 * 60 + offset) for day, offset in [(0, 0), (1, 3), (2, 1), (4, 2)]])
    assert result.status == "OK"
    assert len(result.candidates) == 1
    candidate = result.candidates[0]
    assert candidate["recommended_local_time"] == "19:01"
    assert candidate["evidence_distinct_days"] == 4
    assert "model probability" not in str(candidate).lower()


def test_same_day_clicks_do_not_count_as_days(event_factory):
    result = detect_routines([event_factory(0, 19 * 60 + offset) for offset in range(10)], BaselineConfig(min_occurrences=3))
    assert result.status == "INSUFFICIENT_DATA"
    assert not result.candidates


def test_inconsistent_times_abstain(event_factory):
    result = detect_routines([event_factory(day, minute) for day, minute in [(0, 8 * 60), (1, 12 * 60), (2, 18 * 60)]])
    assert result.status == "INSUFFICIENT_DATA"
    assert result.abstention_reason == "NO_STABLE_TIME_PATTERN"


def test_automated_contaminated_and_failed_rows_are_not_evidence(event_factory):
    events = [
        event_factory(i, origin=origin) for i, origin in enumerate(["SCENE", "SCHEDULE", "RULE", "SYSTEM", "UNKNOWN"])
    ] + [event_factory(7, environment="DEVELOPMENT"), event_factory(8, source="SIMULATOR"), event_factory(9, outcome="FAILED")]
    result = detect_routines(events)
    assert result.status == "INSUFFICIENT_DATA"
    assert not result.candidates


def test_midnight_is_circular(event_factory):
    result = detect_routines([event_factory(day, minute) for day, minute in [(0, 23 * 60 + 58), (1, 3), (2, 1)]])
    assert result.status == "OK"
    assert result.candidates[0]["time_dispersion_minutes"] <= 5
    assert result.candidates[0]["recommended_local_time"] in {"23:58", "00:01", "00:03"}
    assert circular_distance_minutes(1438, 3) == 5


def test_devices_and_actions_are_not_merged(event_factory):
    events = [event_factory(day, 19 * 60, device="one", action="ON") for day in range(3)]
    events += [event_factory(day, 19 * 60, device="two", action="ON") for day in range(3)]
    result = detect_routines(events)
    assert len(result.candidates) == 2
    assert {item["device_id_pseudo"] for item in result.candidates} == {"dev-one", "dev-two"}


def test_zero_rows_abstain():
    result = detect_routines([])
    assert result.status == "INSUFFICIENT_DATA"
    assert result.abstention_reason == "NO_ELIGIBLE_EVENTS"


def test_controlled_validation_is_not_production(event_factory):
    events = [event_factory(day, 19 * 60, environment="DEVELOPMENT") for day in range(3)]
    assert detect_routines(events).status == "INSUFFICIENT_DATA"
    result = detect_routines(events, BaselineConfig(
        validation_mode="CONTROLLED_VALIDATION", allowed_data_environments=("DEVELOPMENT",)))
    assert result.status == "OK"
    assert result.candidates[0]["validation_mode"] == "CONTROLLED_VALIDATION"


def test_owner_behavior_validation_allows_reviewed_simulator_target(event_factory):
    events = [event_factory(day, 19 * 60, environment="DEVELOPMENT", source="SIMULATOR")
              for day in range(3)]
    result = detect_routines(events, BaselineConfig(validation_mode="OWNER_BEHAVIOR_VALIDATION"))
    assert result.status == "OK"
    assert result.candidates[0]["validation_mode"] == "OWNER_BEHAVIOR_VALIDATION"


def test_schedule_duplicate_is_marked(event_factory):
    events = [event_factory(day, 19 * 60) for day in range(3)]
    result = detect_routines(events)
    candidate = result.candidates
    marked = mark_already_automated(candidate, [ScheduleTruth(
        property_id_pseudo="pro-property", device_id_pseudo="dev-dev-1", normalized_action="ON",
        normalized_value="ON", local_time="19:02", timezone="Africa/Casablanca")])
    assert marked[0]["eligibility_state"] == "ALREADY_AUTOMATED"
