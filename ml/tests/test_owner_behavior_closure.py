from __future__ import annotations

from casahost_ml.baseline.routine import BaselineConfig
from casahost_ml.evaluation.owner_behavior_closure import evaluate_per_property


def test_closure_keeps_property_evaluation_isolated(event_factory):
    first_property = [
        event_factory(day, 19 * 60, environment="DEVELOPMENT", source="SIMULATOR")
        for day in range(6)
    ]
    second_property = [
        event.model_copy(update={
            "property_id_pseudo": "pro-other",
            "dataset_event_id": f"other-{index}",
        })
        for index, event in enumerate(first_property)
    ]
    result = evaluate_per_property(
        first_property + second_property,
        BaselineConfig(
            validation_mode="OWNER_BEHAVIOR_VALIDATION",
            allowed_data_environments=("DEVELOPMENT",),
            min_distinct_days=3,
            min_occurrences=3,
        ),
    )

    assert result["property_count"] == 2
    assert set(result["baseline"]["per_property"]) == {"pro-property", "pro-other"}
    assert all(
        property_result["baseline_status"] == "OK"
        for property_result in result["baseline"]["per_property"].values()
    )
    assert result["chronological_evaluation"]["random_split"] is False
    assert set(result["chronological_evaluation"]["per_property"]) == {
        "pro-property", "pro-other",
    }


def test_closure_reports_per_property_readiness_fields(event_factory):
    events = [event_factory(day, 19 * 60) for day in range(3)]
    result = evaluate_per_property(events)
    readiness = result["readiness"]

    assert set(readiness) >= {
        "approved_data_pipeline",
        "baseline_evaluation",
        "PER_PROPERTY_MODEL_READINESS",
    }
    assert readiness["approved_data_pipeline"] == "READY"
    assert readiness["baseline_evaluation"] == "READY"
    assert readiness["PER_PROPERTY_MODEL_READINESS"] == "NOT_READY"


def test_empty_closure_is_not_ready_without_global_pooling():
    result = evaluate_per_property([])
    assert result["property_count"] == 0
    assert result["baseline"]["candidate_count"] == 0
    assert result["readiness"] == {
        "approved_data_pipeline": "NOT_READY",
        "baseline_evaluation": "NOT_READY",
        "PER_PROPERTY_MODEL_READINESS": "NOT_READY",
        "per_property": {},
    }
