from __future__ import annotations

"""Property-scoped registry for the offline Schedule Opportunity model."""

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from casahost_ml.features.contracts import SCHEDULE_FEATURE_VERSION
from casahost_ml.models.recommendation import (
    MODEL_VERSION,
    RECOMMENDATION_TYPE,
    TARGET_VERSION,
    PerPropertyScheduleOpportunityModelV1,
    RecommendationContractError,
    RecommendationFeatureEncoder,
)


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def recommendation_registry_path(root: Path, property_id_pseudo: str) -> Path:
    return Path(root) / "schedule-opportunity" / f"property_{property_id_pseudo}" / "model_v1"


def write_recommendation_artifact(
    model: PerPropertyScheduleOpportunityModelV1, root: Path, *, training_result: dict[str, Any],
    dataset_version: str, source_snapshot_checksum: str, feature_artifact_checksum: str,
    validation_mode: str,
) -> dict[str, Any]:
    if model.model is None or model.encoder is None or model.training_status not in {"TRAINED", "VALIDATED", "FAILED_VALIDATION"}:
        raise RecommendationContractError("MODEL_NOT_READY_NO_ARTIFACT_CREATED")
    destination = recommendation_registry_path(root, model.property_id_pseudo)
    if destination.exists():
        raise RecommendationContractError("MODEL_ARTIFACT_EXISTS")
    destination.mkdir(parents=True, exist_ok=False)
    model_path = destination / "model.json"
    model.model.save_model(str(model_path))
    schema_path = destination / "feature_schema.json"
    schema_path.write_text(json.dumps({
        "feature_version": SCHEDULE_FEATURE_VERSION,
        "numeric_features": list(model.encoder.to_dict()["numeric_features"]),
        "categorical_features": list(model.encoder.to_dict()["categorical_features"]),
        "encoding": model.encoder.to_dict(),
    }, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    explanation_path = destination / "explanation_contract.json"
    explanation_path.write_text(json.dumps({
        "contract_version": "schedule_opportunity_explanation_v1",
        "factors": ["observed_on_n_days", "usually_around_local_time", "time_dispersion_minutes",
                    "occurrence_ratio", "recent_occurrences", "routine_persistence"],
        "owner_facing_natural_language": False,
    }, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    evaluation_path = destination / "evaluation.json"
    evaluation_path.write_text(json.dumps(training_result, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    baseline_path = destination / "baseline_evaluation.json"
    baseline_path.write_text(json.dumps(training_result.get("baseline_evaluation", {}), indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    metadata = {
        "property_id_pseudo": model.property_id_pseudo,
        "recommendation_type": RECOMMENDATION_TYPE,
        "model_version": MODEL_VERSION,
        "target": "ROUTINE_PERSISTENCE",
        "target_version": TARGET_VERSION,
        "feature_version": SCHEDULE_FEATURE_VERSION,
        "dataset_version": dataset_version,
        "source_snapshot_checksum": source_snapshot_checksum,
        "feature_artifact_checksum": feature_artifact_checksum,
        "validation_mode": validation_mode,
        "random_seed": model.random_seed,
        "xgboost_version": _package_version("xgboost"),
        "sklearn_version": _package_version("scikit-learn"),
        "training_result": training_result,
        "lifecycle_status": model.training_status,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "baseline_thresholds_frozen": True,
        "artifact_checksum": _sha(model_path),
        "checksums": {"model": _sha(model_path), "feature_schema": _sha(schema_path),
                      "explanation_contract": _sha(explanation_path), "evaluation": _sha(evaluation_path),
                      "baseline_evaluation": _sha(baseline_path)},
    }
    metadata_path = destination / "metadata.json"
    metadata_path.write_text(json.dumps(metadata, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    (destination / "metadata.sha256").write_text(_sha(metadata_path) + "\n", encoding="utf-8")
    return {"path": str(destination), "artifact_checksum": metadata["artifact_checksum"],
            "feature_artifact_checksum": feature_artifact_checksum,
            "files": sorted(path.name for path in destination.iterdir())}


def _package_version(name: str) -> str | None:
    try:
        from importlib.metadata import version
        return version(name)
    except Exception:
        return None


def load_recommendation_artifact(root: Path, property_id_pseudo: str, *,
                                 expected_feature_artifact_checksum: str | None = None,
                                 expected_source_snapshot_checksum: str | None = None) -> PerPropertyScheduleOpportunityModelV1:
    destination = recommendation_registry_path(root, property_id_pseudo)
    try:
        metadata = json.loads((destination / "metadata.json").read_text(encoding="utf-8"))
        schema = json.loads((destination / "feature_schema.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise RecommendationContractError("MODEL_ARTIFACT_NOT_FOUND") from error
    if metadata.get("property_id_pseudo") != property_id_pseudo:
        raise RecommendationContractError("PROPERTY_SCOPE_MISMATCH")
    if metadata.get("feature_version") != SCHEDULE_FEATURE_VERSION:
        raise RecommendationContractError("FEATURE_VERSION_MISMATCH")
    if metadata.get("target_version") != TARGET_VERSION:
        raise RecommendationContractError("TARGET_VERSION_MISMATCH")
    if expected_feature_artifact_checksum is not None and metadata.get("feature_artifact_checksum") != expected_feature_artifact_checksum:
        raise RecommendationContractError("FEATURE_ARTIFACT_CHECKSUM_MISMATCH")
    if expected_source_snapshot_checksum is not None and metadata.get("source_snapshot_checksum") != expected_source_snapshot_checksum:
        raise RecommendationContractError("SOURCE_SNAPSHOT_CHECKSUM_MISMATCH")
    if (destination / "metadata.sha256").read_text(encoding="utf-8").strip() != _sha(destination / "metadata.json"):
        raise RecommendationContractError("METADATA_CHECKSUM_MISMATCH")
    checksums = metadata.get("checksums", {})
    for name, key in (("model.json", "model"), ("feature_schema.json", "feature_schema"),
                      ("explanation_contract.json", "explanation_contract"), ("evaluation.json", "evaluation"),
                      ("baseline_evaluation.json", "baseline_evaluation")):
        if checksums.get(key) != _sha(destination / name):
            raise RecommendationContractError(f"{key.upper()}_CHECKSUM_MISMATCH")
    try:
        from xgboost import XGBClassifier
    except ImportError as error:
        raise RecommendationContractError("XGBOOST_DEPENDENCY_MISSING") from error
    model = PerPropertyScheduleOpportunityModelV1(property_id_pseudo=property_id_pseudo)
    model.encoder = RecommendationFeatureEncoder.from_dict(schema["encoding"])
    model.model = XGBClassifier()
    model.model.load_model(str(destination / "model.json"))
    model.threshold = metadata.get("training_result", {}).get("evaluation", {}).get("threshold")
    model.training_status = str(metadata.get("lifecycle_status", "TRAINED"))
    model.supported_capabilities = tuple(metadata.get("training_result", {}).get("supported_capabilities", []))
    return model

