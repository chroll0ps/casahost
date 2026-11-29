from __future__ import annotations

"""R6 candidate dataset, training, and offline inference orchestration."""

import hashlib
import json
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path
from typing import Any, Mapping, Sequence

import pyarrow as pa
import pyarrow.parquet as pq

from casahost_ml.features.artifacts import read_feature_artifact
from casahost_ml.features.contracts import SCHEDULE_FEATURE_VERSION
from casahost_ml.models.recommendation import (
    RECOMMENDATION_TYPE,
    TARGET_VERSION,
    PerPropertyScheduleOpportunityModelV1,
    RecommendationContractError,
    RecommendationReadinessConfig,
    assess_recommendation_readiness,
    candidate_dataset_checksum,
    _date_value,
)
from casahost_ml.models.recommendation_registry import (
    load_recommendation_artifact,
    write_recommendation_artifact,
)
from casahost_ml.models.tracking import log_mlflow_run


def _schema() -> pa.Schema:
    return pa.schema([
        pa.field("candidate_id", pa.large_string(), nullable=False),
        pa.field("property_id_pseudo", pa.large_string(), nullable=False),
        pa.field("room_id_pseudo", pa.large_string()),
        pa.field("device_id_pseudo", pa.large_string(), nullable=False),
        pa.field("capability", pa.large_string(), nullable=False),
        pa.field("normalized_action", pa.large_string(), nullable=False),
        pa.field("normalized_value", pa.large_string()),
        pa.field("property_timezone", pa.large_string(), nullable=False),
        pa.field("occurrence_count", pa.int64(), nullable=False),
        pa.field("distinct_local_days", pa.int64(), nullable=False),
        pa.field("representative_local_time", pa.large_string(), nullable=False),
        pa.field("circular_time_dispersion_minutes", pa.float64(), nullable=False),
        pa.field("occurrence_ratio", pa.float64(), nullable=False),
        pa.field("days_since_last_occurrence", pa.int64(), nullable=False),
        pa.field("recent_occurrence_count", pa.int64(), nullable=False),
        pa.field("weekday_consistency", pa.float64(), nullable=False),
        pa.field("weekend_consistency", pa.float64(), nullable=False),
        pa.field("recent_vs_historical_frequency", pa.float64(), nullable=False),
        pa.field("routine_strength", pa.float64(), nullable=False),
        pa.field("observation_window_days", pa.int64(), nullable=False),
        pa.field("eligibility_state", pa.large_string(), nullable=False),
        pa.field("observation_window_start", pa.date32(), nullable=False),
        pa.field("observation_window_end", pa.date32(), nullable=False),
        pa.field("routine_persistence", pa.bool_()),
        pa.field("target_version", pa.large_string(), nullable=False),
    ])


def candidate_arrow_schema() -> pa.Schema:
    return _schema()


def label_routine_persistence(
    candidates: Sequence[Mapping[str, Any]],
    future_candidates: Sequence[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    """Attach a target using only a later observation window.

    The caller supplies immutable candidate projections for the earlier and
    later windows.  A label is positive only when the same property-scoped
    action key remains eligible in a strictly later window.  No label is
    inferred from Owner acceptance or from unavailable Schedule state.
    """
    def key(row: Mapping[str, Any]) -> tuple[Any, ...]:
        return (row.get("property_id_pseudo"), row.get("room_id_pseudo"), row.get("device_id_pseudo"),
                row.get("capability"), row.get("normalized_action"), row.get("normalized_value"))
    later: dict[tuple[Any, ...], list[Mapping[str, Any]]] = {}
    for row in future_candidates:
        if row.get("eligibility_state") == "ELIGIBLE":
            later.setdefault(key(row), []).append(row)
    output: list[dict[str, Any]] = []
    for row in candidates:
        current_end = _date_value(row, "observation_window_end")
        positive = any(_date_value(candidate, "observation_window_start") > current_end
                       for candidate in later.get(key(row), ()))
        item = dict(row)
        item["routine_persistence"] = positive
        item["target_version"] = TARGET_VERSION
        output.append(item)
    return output


def _candidate_table(rows: Sequence[Mapping[str, Any]]) -> pa.Table:
    try:
        table = pa.Table.from_pylist([dict(row) for row in rows], schema=_schema())
    except (pa.ArrowException, TypeError, ValueError) as error:
        raise RecommendationContractError("CANDIDATE_SCHEMA_INVALID") from error
    if any(value is None for value in table.column("property_id_pseudo").to_pylist()):
        raise RecommendationContractError("PROPERTY_SCOPE_MISSING")
    return table


def write_candidate_dataset(rows: Sequence[Mapping[str, Any]], output: Path, metadata_path: Path | None = None,
                            *, property_id_pseudo: str, dataset_version: str = "schedule_opportunity_candidates_v1",
                            validation_mode: str = "SYNTHETIC_TEST_FIXTURE") -> dict[str, Any]:
    """Write a new immutable, non-operational candidate artifact."""
    output = Path(output)
    metadata_path = metadata_path or output.with_suffix(".metadata.json")
    if output.exists() or metadata_path.exists():
        raise RecommendationContractError("CANDIDATE_ARTIFACT_EXISTS")
    rows = list(rows)
    if any(row.get("property_id_pseudo") != property_id_pseudo for row in rows):
        raise RecommendationContractError("PROPERTY_SCOPE_MISMATCH")
    if any(row.get("target_version") != TARGET_VERSION for row in rows):
        raise RecommendationContractError("TARGET_VERSION_MISMATCH")
    table = _candidate_table(rows)
    output.parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(table, output, compression="zstd", version="2.6", use_dictionary=False)
    content_checksum = hashlib.sha256(output.read_bytes()).hexdigest()
    metadata = {
        "dataset_version": dataset_version, "schema_version": "schedule_opportunity_candidates_schema_v1",
        "property_id_pseudo": property_id_pseudo, "row_count": len(rows),
        "content_sha256": content_checksum, "candidate_dataset_checksum": candidate_dataset_checksum(rows),
        "validation_mode": validation_mode, "target_version": TARGET_VERSION,
    }
    metadata_path.write_text(json.dumps(metadata, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return metadata


def read_candidate_dataset(path: Path, metadata_path: Path | None = None) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    path = Path(path)
    table = pq.read_table(path)
    if table.schema != _schema():
        raise RecommendationContractError("CANDIDATE_SCHEMA_MISMATCH")
    metadata_path = metadata_path or path.with_suffix(".metadata.json")
    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    if metadata.get("content_sha256") != hashlib.sha256(path.read_bytes()).hexdigest():
        raise RecommendationContractError("CANDIDATE_CHECKSUM_MISMATCH")
    rows = table.to_pylist()
    if int(metadata.get("row_count", -1)) != len(rows):
        raise RecommendationContractError("CANDIDATE_ROW_COUNT_MISMATCH")
    if any(row.get("property_id_pseudo") != metadata.get("property_id_pseudo") for row in rows):
        raise RecommendationContractError("PROPERTY_SCOPE_MISMATCH")
    if metadata.get("target_version") != TARGET_VERSION:
        raise RecommendationContractError("TARGET_VERSION_MISMATCH")
    return rows, metadata


def _dependency_version(package: str) -> str | None:
    try:
        return version(package)
    except PackageNotFoundError:
        return None


def _rows_from_input(path: Path, metadata_path: Path | None) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    # Candidate datasets are explicitly target-bearing; frozen feature
    # artifacts remain target-free and are handled as DATA_NOT_READY.
    try:
        return read_candidate_dataset(path, metadata_path)
    except (RecommendationContractError, OSError, KeyError, json.JSONDecodeError):
        table, manifest = read_feature_artifact(path, metadata_path)
        rows = table.to_pylist()
        return rows, {
            "dataset_version": manifest.source_dataset_version,
            "source_snapshot_checksum": manifest.source_snapshot_checksum,
            "feature_artifact_checksum": manifest.content_checksum,
            "feature_version": manifest.feature_version,
            "validation_mode": manifest.validation_mode,
            "row_count": len(rows),
            "target_version": TARGET_VERSION,
        }


def train_schedule_opportunity_model(
    input_path: Path, *, property_id_pseudo: str, model_root: Path,
    metadata_path: Path | None = None, readiness_config: RecommendationReadinessConfig | None = None,
    tracking_uri: str | None = None, report_path: Path | None = None,
) -> dict[str, Any]:
    rows, source = _rows_from_input(input_path, metadata_path)
    if source.get("feature_version") not in (None, SCHEDULE_FEATURE_VERSION):
        raise RecommendationContractError("FEATURE_VERSION_MISMATCH")
    readiness = assess_recommendation_readiness(rows, property_id_pseudo=property_id_pseudo, config=readiness_config)
    result: dict[str, Any] = {
        "recommendation_type": RECOMMENDATION_TYPE,
        "feature_contract": SCHEDULE_FEATURE_VERSION,
        "target": "ROUTINE_PERSISTENCE",
        "property_id_pseudo": property_id_pseudo,
        "SCHEDULE_RECOMMENDATION_MODEL_READINESS_V1": readiness,
        "real_model": "DATA_NOT_READY",
        "model_created": False,
        "operational_database_modified": False,
        "mqtt_device_execution": False,
        "source": {key: value for key, value in source.items() if "password" not in str(key).lower()},
        "xgboost_version": _dependency_version("xgboost"),
        "scikit_learn_version": _dependency_version("scikit-learn"),
        "mlflow_version": _dependency_version("mlflow"),
    }
    if readiness["status"] != "READY":
        if report_path:
            report_path.parent.mkdir(parents=True, exist_ok=True)
            report_path.write_text(json.dumps(result, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
        return result
    model = PerPropertyScheduleOpportunityModelV1(property_id_pseudo=property_id_pseudo)
    training = model.fit(rows, config=readiness_config)
    result.update(training)
    result["real_model"] = training.get("lifecycle_status", "TRAINED")
    if model.model is not None and model.encoder is not None:
        registry = write_recommendation_artifact(
            model, model_root, training_result=training,
            dataset_version=str(source.get("dataset_version", "UNKNOWN")),
            source_snapshot_checksum=str(source.get("source_snapshot_checksum", candidate_dataset_checksum(rows))),
            feature_artifact_checksum=str(source.get("feature_artifact_checksum", candidate_dataset_checksum(rows))),
            validation_mode=str(source.get("validation_mode", "SYNTHETIC_TEST_FIXTURE")),
        )
        result["model_created"] = True
        result["registry"] = registry
        result["real_model"] = model.training_status
        result["mlflow"] = log_mlflow_run(
            tracking_uri=tracking_uri or "file:mlruns",
            experiment_name=f"casahost/schedule-opportunity/property_{property_id_pseudo}",
            property_id_pseudo=property_id_pseudo,
            params={"feature_version": SCHEDULE_FEATURE_VERSION, "target_version": TARGET_VERSION,
                    "dataset_version": source.get("dataset_version", "UNKNOWN"),
                    "random_seed": model.random_seed, "validation_mode": source.get("validation_mode", "UNKNOWN")},
            metrics={key: value for key, value in training.get("evaluation", {}).items() if isinstance(value, (int, float))},
            artifacts={"evaluation": Path(registry["path"]) / "evaluation.json"},
            component="SCHEDULE_OPPORTUNITY_RECOMMENDER",
        )
        try:
            loaded = load_recommendation_artifact(model_root, property_id_pseudo,
                                                   expected_feature_artifact_checksum=registry["feature_artifact_checksum"])
            result["property_reload_isolation"] = "PASS" if loaded.property_id_pseudo == property_id_pseudo else "FAIL"
        except Exception as error:  # pragma: no cover - defensive artifact guard
            result["property_reload_isolation"] = "FAIL"
            result["reload_error"] = type(error).__name__
    else:
        result["model_created"] = False
    if report_path:
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(result, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    return result
