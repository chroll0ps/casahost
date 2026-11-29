from __future__ import annotations

from casahost_ml.extraction.owner_behavior_timing import (
    classify_timing_payload,
    classify_timing_session,
)


def _session(count: int, shortest: float | None, median: float | None,
             longest: float | None, subgroup_id: str = "A-01") -> dict:
    return {
        "subgroup_id": subgroup_id,
        "parent_group": subgroup_id[0],
        "device_name": "Bedroom Light",
        "capability": "TURN_ON",
        "local_date": "2026-09-15",
        "local_start_time": "19:00:00",
        "local_end_time": "19:01:00",
        "successful_direct_manual_command_count": count,
        "shortest_inter_command_seconds": shortest,
        "median_inter_command_seconds": median,
        "longest_inter_command_seconds": longest,
        "burst_indicator": False,
        "repeated_alternating_pattern_indicator": False,
        "likely_interaction_character": "NORMAL_USAGE",
        "owner_decision": "REQUIRED",
    }


def test_single_command_is_yes_candidate():
    classification, _ = classify_timing_session(_session(1, None, None, None))
    assert classification == "YES_CANDIDATE"


def test_all_gaps_at_least_thirty_seconds_are_yes_candidate():
    classification, _ = classify_timing_session(_session(2, 60, 60, 60))
    assert classification == "YES_CANDIDATE"


def test_all_gaps_at_most_ten_seconds_are_no_candidate():
    classification, _ = classify_timing_session(_session(2, 5, 5, 5))
    assert classification == "NO_CANDIDATE"


def test_three_and_four_second_gaps_are_no_candidate():
    classification, _ = classify_timing_session(_session(3, 3, 3.5, 4))
    assert classification == "NO_CANDIDATE"


def test_mixed_fast_and_slow_gaps_are_unsure():
    classification, _ = classify_timing_session(_session(3, 4, 62, 120))
    assert classification == "UNSURE"


def test_fifteen_second_gap_is_unsure():
    classification, _ = classify_timing_session(_session(2, 15, 15, 15))
    assert classification == "UNSURE"


def test_ten_second_boundary_is_no_candidate():
    classification, _ = classify_timing_session(_session(2, 10, 10, 10))
    assert classification == "NO_CANDIDATE"


def test_thirty_second_boundary_is_yes_candidate():
    classification, _ = classify_timing_session(_session(2, 30, 30, 30))
    assert classification == "YES_CANDIDATE"


def test_payload_preserves_required_decision_and_emits_summary_fields():
    payload = classify_timing_payload({
        "runtime_status": "OK",
        "subgroups": [
            _session(1, None, None, None, "A-01"),
            _session(2, 5, 5, 5, "B-01"),
            _session(2, 15, 15, 15, "C-01"),
        ],
    })

    assert payload["total_sessions"] == 3
    assert payload["yes_candidate_sessions"] == 1
    assert payload["no_candidate_sessions"] == 1
    assert payload["unsure_sessions"] == 1
    assert payload["commands_represented_by_yes_candidate"] == 1
    assert payload["commands_represented_by_no_candidate"] == 2
    assert payload["commands_represented_by_unsure"] == 2
    assert all(item["owner_decision"] == "REQUIRED" for item in payload["subgroups"])
    assert payload["manifest_status"] == "PENDING_REVIEW"
    assert payload["approval_required"] is True
