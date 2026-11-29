from datetime import datetime, timedelta, timezone

from casahost_ml.models.contracts import (
    HierarchicalNextActionPredictionV1,
    ParameterPrediction,
    PredictionDecision,
)
from casahost_ml.models.hierarchical import assess_hierarchical_readiness, build_action_target_mapping
from casahost_ml.models.parameters import ActionParameterEstimatorV1, ActionParameterReadinessConfig, assess_action_parameter_readiness
from casahost_ml.models.registry import write_hierarchical_component_metadata
from casahost_ml.models.tracking import log_mlflow_run
from casahost_ml.models.taxonomy import (
    ParameterSemantics,
    legacy_flat_target_identity,
    parameter_semantics,
    primary_action_identity,
)


def _row(index: int, *, value: str | None = None, capability: str = "SET_POSITION", action: str = "SET_POSITION", device: str = "dev-a") -> dict:
    stamp = datetime(2026, 1, 1, 19, 0, tzinfo=timezone.utc) + timedelta(days=index)
    return {
        "feature_row_id": f"row-{index}", "property_id_pseudo": "pro-a",
        "observation_cutoff_utc": stamp, "observation_local_date": stamp.date(),
        "local_hour": 19, "target_next_device_id_pseudo": device,
        "target_next_device_type": "CURTAIN" if capability == "SET_POSITION" else "LIGHT",
        "target_next_capability": capability, "target_next_normalized_action": action,
        "target_next_normalized_value": value, "target_minutes_until_next_action": 10.0,
    }


def test_numeric_parameter_does_not_create_primary_classes() -> None:
    left, right = _row(0, value="25"), _row(1, value="75")
    assert primary_action_identity(left) == primary_action_identity(right)
    assert legacy_flat_target_identity(left) != legacy_flat_target_identity(right)


def test_action_identity_keeps_action_and_device_boundaries() -> None:
    assert primary_action_identity(_row(0, capability="TURN_ON", action="ON")) != primary_action_identity(_row(0, capability="TURN_OFF", action="OFF"))
    assert primary_action_identity(_row(0, device="dev-a")) != primary_action_identity(_row(0, device="dev-b"))


def test_parameter_semantics_are_explicit() -> None:
    assert parameter_semantics("TURN_ON") is ParameterSemantics.NO_PARAMETER
    assert parameter_semantics("SET_MODE") is ParameterSemantics.CATEGORICAL_PARAMETER
    assert parameter_semantics("SET_TEMPERATURE") is ParameterSemantics.CONTINUOUS_NUMERIC_PARAMETER
    assert parameter_semantics("NEW_CAPABILITY") is ParameterSemantics.OTHER_UNSUPPORTED


def test_target_mapping_is_deterministic_and_hierarchical_readiness_is_independent() -> None:
    rows = [_row(index, value=str(20 + index)) for index in range(25)]
    assert build_action_target_mapping(rows) == build_action_target_mapping(list(reversed(rows)))
    result = assess_hierarchical_readiness(rows)
    assert "NEXT_ACTION_RANKER_READINESS" in result
    assert "ACTION_PARAMETER_MODEL_READINESS" in result
    assert "TIME_WINDOW_MODEL_READINESS" in result


def test_parameter_estimator_abstains_without_enough_train_support() -> None:
    rows = [_row(index, value=str(20 + index)) for index in range(4)]
    estimator = ActionParameterEstimatorV1("pro-a", primary_action_identity(rows[0]))
    result = estimator.fit(rows)
    assert result["status"] == "DATA_NOT_READY"
    assert estimator.predict(property_id_pseudo="pro-a", action_identity=primary_action_identity(rows[0]))["status"] == "ABSTAIN"


def test_categorical_parameter_is_separate_from_numeric_parameter() -> None:
    rows = [_row(index, value=("COOL" if index % 2 else "HEAT"), capability="SET_MODE", action="SET_MODE") for index in range(35)]
    estimator = ActionParameterEstimatorV1("pro-a", primary_action_identity(rows[0]))
    result = estimator.fit(rows, config=ActionParameterReadinessConfig(min_validation_examples=7))
    assert result["status"] == "TRAINED"
    assert result["value"] in {"COOL", "HEAT"}


def test_hierarchical_contract_allows_independent_parameter_abstention() -> None:
    row = _row(0, value="25")
    contract = HierarchicalNextActionPredictionV1(
        property_id_pseudo="pro-a", prediction_id="p-1",
        observation_cutoff_utc=row["observation_cutoff_utc"],
        prediction_decision=PredictionDecision.PREDICT,
        parameter_prediction=ParameterPrediction(
            parameter_semantics="ORDINAL_PARAMETER", decision=PredictionDecision.ABSTAIN,
            abstention_reason="PARAMETER_MODEL_NOT_READY",
        ), feature_version="next_action_features_v1",
        target_taxonomy_version="next_action_identity_v2",
        generated_at=datetime.now(timezone.utc),
    )
    assert contract.parameter_prediction is not None
    assert contract.parameter_prediction.decision is PredictionDecision.ABSTAIN


def test_registry_components_are_property_scoped_and_isolated(tmp_path) -> None:
    result = write_hierarchical_component_metadata(
        tmp_path, property_id_pseudo="pro-a", component="time_estimator",
        payload={"readiness": "READY"}, source_snapshot_checksum="s",
        feature_artifact_checksum="f", model_version="time_v1",
    )
    assert result["artifact_created"] is False
    assert (tmp_path / "next-action" / "property_pro-a" / "model_v1" / "time_estimator" / "metadata.json").exists()


def test_mlflow_metadata_is_safe_when_disabled() -> None:
    result = log_mlflow_run(
        tracking_uri=None, experiment_name="casahost/test", property_id_pseudo="pro-a",
        params={"db_password": "never-log"}, metrics={}, component="PARAMETER_ESTIMATOR",
    )
    assert result["component"] == "PARAMETER_ESTIMATOR"
    assert "never-log" not in str(result)
