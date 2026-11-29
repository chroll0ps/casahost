from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

from casahost_ml.models.ranker import NextActionRankerV1
from casahost_ml.models.taxonomy import TARGET_TAXONOMY_VERSION, CAPABILITY_PARAMETER_SEMANTICS


class ModelRegistryError(ValueError):
    pass


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _rewrite_metadata(path: Path, updates: dict, *, checksum_name: str = "metadata.sha256") -> None:
    """Apply post-run metadata without changing serialized model bytes."""
    payload = json.loads(path.read_text(encoding="utf-8"))
    payload.update(updates)
    path.write_text(json.dumps(payload, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    path.with_name(checksum_name).write_text(_sha(path) + "\n", encoding="utf-8")


def update_ranker_artifact_metadata(root: Path, updates: dict) -> None:
    metadata = Path(root) / "metadata.json"
    if not metadata.exists():
        raise ModelRegistryError("MODEL_METADATA_NOT_FOUND")
    _rewrite_metadata(metadata, updates)


def registry_path(root: Path, property_id_pseudo: str) -> Path:
    return Path(root) / "next-action" / f"property_{property_id_pseudo}" / "model_v1"


def hierarchical_registry_path(root: Path, property_id_pseudo: str) -> Path:
    """R5.1 component-isolated registry root; never shares R4/R5 artifacts."""
    return registry_path(root, property_id_pseudo)


def write_hierarchical_component_metadata(
    root: Path, *, property_id_pseudo: str, component: str,
    payload: dict, source_snapshot_checksum: str,
    feature_artifact_checksum: str, model_version: str,
) -> dict:
    """Write metadata/contracts for one component without creating a model.

    The caller supplies only safe evaluation metadata.  Component directories
    are intentionally separate so parameter models cannot overwrite the action
    ranker or time estimator.
    """
    allowed = {"action_ranker", "time_estimator"}
    if component.startswith("parameter_models/capability_"):
        allowed.add(component)
    if component not in allowed:
        raise ModelRegistryError("INVALID_HIERARCHICAL_COMPONENT")
    destination = hierarchical_registry_path(root, property_id_pseudo) / component
    destination.mkdir(parents=True, exist_ok=False)
    metadata = {
        "property_id_pseudo": property_id_pseudo,
        "component": component,
        "model_version": model_version,
        "target_taxonomy_version": TARGET_TAXONOMY_VERSION,
        "source_snapshot_checksum": source_snapshot_checksum,
        "feature_artifact_checksum": feature_artifact_checksum,
        "payload": payload,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    path = destination / "metadata.json"
    path.write_text(json.dumps(metadata, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    return {"path": str(destination), "metadata": str(path), "artifact_created": False}


def write_ranker_artifact(
    ranker: NextActionRankerV1,
    root: Path,
    *,
    training_result: dict,
    dataset_version: str,
    source_snapshot_checksum: str,
    feature_artifact_checksum: str,
    lifecycle_status: str = "TRAINED",
) -> dict:
    if ranker.training_status != "TRAINED" or ranker.model is None or ranker.encoder is None:
        raise ModelRegistryError("MODEL_NOT_READY_NO_ARTIFACT_CREATED")
    destination = registry_path(root, ranker.property_id_pseudo)
    if destination.exists():
        raise ModelRegistryError("MODEL_ARTIFACT_EXISTS")
    destination.mkdir(parents=True, exist_ok=False)
    model_path = destination / "action_ranker.json"
    ranker.model.save_model(str(model_path))
    (destination / "feature_schema.json").write_text(json.dumps({
        "feature_version": ranker.feature_version,
        "feature_names": ranker.encoder.to_dict()["feature_names"],
        "encoding": ranker.encoder.to_dict(),
    }, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    (destination / "target_mapping.json").write_text(json.dumps(ranker.target_mapping, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    (destination / "action_target_mapping.json").write_text(json.dumps({
        "taxonomy_version": TARGET_TAXONOMY_VERSION,
        "identity_definition": "device_id_pseudo|device_type|capability|normalized_action",
        "mapping": ranker.target_mapping,
    }, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    (destination / "parameter_contract.json").write_text(json.dumps({
        "taxonomy_version": TARGET_TAXONOMY_VERSION,
        "parameter_estimator": training_result.get("parameter_estimator_status", "DATA_NOT_READY"),
        "capability_parameter_semantics": {key: value.value for key, value in CAPABILITY_PARAMETER_SEMANTICS.items()},
        "primary_identity_excludes": ["normalized_value"],
    }, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    (destination / "baseline_evaluation.json").write_text(json.dumps(
        training_result.get("baseline", {}), indent=2, sort_keys=True, default=str
    ) + "\n", encoding="utf-8")
    metadata = {
        **ranker.metadata(), "dataset_version": dataset_version,
        "source_snapshot_checksum": source_snapshot_checksum,
        "feature_artifact_checksum": feature_artifact_checksum,
        "training_result": training_result,
        "training_window": training_result.get("readiness", {}).get("chronological_training_window"),
        "validation_window": training_result.get("readiness", {}).get("chronological_validation_window"),
        "training_row_count": training_result.get("readiness", {}).get("training_examples"),
        "validation_row_count": training_result.get("readiness", {}).get("validation_examples"),
        "baseline_metrics": training_result.get("baseline"),
        "model_metrics": training_result.get("evaluation"),
        "readiness_gates": training_result.get("readiness", {}).get("gates"),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "lifecycle_status": lifecycle_status,
    }
    (destination / "evaluation.json").write_text(json.dumps(training_result, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    metadata["artifact_checksum"] = _sha(model_path)
    metadata["checksums"] = {
        "model": metadata["artifact_checksum"],
        "target_mapping": _sha(destination / "target_mapping.json"),
        "action_target_mapping": _sha(destination / "action_target_mapping.json"),
        "parameter_contract": _sha(destination / "parameter_contract.json"),
        "evaluation": _sha(destination / "evaluation.json"),
        "baseline_evaluation": _sha(destination / "baseline_evaluation.json"),
    }
    (destination / "metadata.json").write_text(json.dumps(metadata, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    (destination / "metadata.sha256").write_text(_sha(destination / "metadata.json") + "\n", encoding="utf-8")
    return {"path": str(destination), "files": sorted(path.name for path in destination.iterdir()), "artifact_checksum": metadata["artifact_checksum"]}


def load_ranker_artifact(root: Path, property_id_pseudo: str, *, expected_feature_version: str = "next_action_features_v1",
                         expected_feature_artifact_checksum: str | None = None,
                         expected_source_snapshot_checksum: str | None = None,
                         expected_taxonomy_version: str = TARGET_TAXONOMY_VERSION) -> NextActionRankerV1:
    destination = registry_path(root, property_id_pseudo)
    try:
        metadata = json.loads((destination / "metadata.json").read_text(encoding="utf-8"))
        schema = json.loads((destination / "feature_schema.json").read_text(encoding="utf-8"))
        mapping = json.loads((destination / "target_mapping.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ModelRegistryError("MODEL_ARTIFACT_NOT_FOUND") from error
    if metadata.get("property_id_pseudo") != property_id_pseudo:
        raise ModelRegistryError("PROPERTY_SCOPE_MISMATCH")
    if metadata.get("feature_version") != expected_feature_version:
        raise ModelRegistryError("FEATURE_VERSION_MISMATCH")
    if metadata.get("target_taxonomy_version") != expected_taxonomy_version:
        raise ModelRegistryError("TARGET_TAXONOMY_VERSION_MISMATCH")
    if expected_feature_artifact_checksum is not None and metadata.get("feature_artifact_checksum") != expected_feature_artifact_checksum:
        raise ModelRegistryError("FEATURE_ARTIFACT_CHECKSUM_MISMATCH")
    if expected_source_snapshot_checksum is not None and metadata.get("source_snapshot_checksum") != expected_source_snapshot_checksum:
        raise ModelRegistryError("SOURCE_SNAPSHOT_CHECKSUM_MISMATCH")
    checksums = metadata.get("checksums", {})
    metadata_digest = (destination / "metadata.sha256").read_text(encoding="utf-8").strip()
    if metadata_digest != _sha(destination / "metadata.json"):
        raise ModelRegistryError("METADATA_CHECKSUM_MISMATCH")
    if checksums.get("target_mapping") and checksums["target_mapping"] != _sha(destination / "target_mapping.json"):
        raise ModelRegistryError("TARGET_MAPPING_CHECKSUM_MISMATCH")
    if checksums.get("action_target_mapping") and checksums["action_target_mapping"] != _sha(destination / "action_target_mapping.json"):
        raise ModelRegistryError("ACTION_TARGET_MAPPING_CHECKSUM_MISMATCH")
    if checksums.get("evaluation") and checksums["evaluation"] != _sha(destination / "evaluation.json"):
        raise ModelRegistryError("EVALUATION_CHECKSUM_MISMATCH")
    model_path = destination / "action_ranker.json"
    if metadata.get("artifact_checksum") != _sha(model_path):
        raise ModelRegistryError("MODEL_ARTIFACT_CHECKSUM_MISMATCH")
    try:
        from xgboost import XGBClassifier
    except ImportError as error:
        raise ModelRegistryError("MODEL_DEPENDENCY_MISSING") from error
    ranker = NextActionRankerV1(property_id_pseudo=property_id_pseudo, feature_version=expected_feature_version)
    ranker.encoder = __import__("casahost_ml.models.encoding", fromlist=["DeterministicFeatureEncoder"]).DeterministicFeatureEncoder.from_dict(schema["encoding"])
    ranker.target_mapping = {str(key): int(value) for key, value in mapping.items()}
    ranker.supported_action_domain = list(metadata.get("supported_action_domain", ranker.target_mapping.keys()))
    ranker.model = XGBClassifier()
    ranker.model.load_model(str(model_path))
    ranker.training_status = metadata.get("lifecycle_status", "TRAINED")
    ranker.abstention_policy = metadata.get("abstention_policy", {"status": "NOT_EVALUABLE", "threshold": None})
    return ranker


def write_time_estimator_artifact(estimator, root: Path, *, training_result: dict,
                                  dataset_version: str, source_snapshot_checksum: str,
                                  feature_artifact_checksum: str,
                                  metadata_extra: dict | None = None) -> dict:
    """Write the timing component only when it independently trained."""
    if getattr(estimator, "training_status", None) != "TRAINED" or getattr(estimator, "model", None) is None:
        raise ModelRegistryError("TIME_MODEL_NOT_READY_NO_ARTIFACT_CREATED")
    destination = registry_path(root, estimator.property_id_pseudo)
    destination.mkdir(parents=True, exist_ok=True)
    model_path = destination / "time_estimator.json"
    estimator.model.save_model(str(model_path))
    feature_schema = destination / "time_feature_schema.json"
    feature_schema.write_text(json.dumps({
        "feature_version": estimator.feature_version,
        "encoding": estimator.encoder.to_dict() if estimator.encoder is not None else None,
    }, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    timing_evaluation = destination / "timing_evaluation.json"
    timing_evaluation.write_text(json.dumps({
        "model_metrics": estimator.model_metrics,
        "baseline_metrics": estimator.baseline_metrics,
        "training_result": training_result,
    }, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    payload = {
        "property_id_pseudo": estimator.property_id_pseudo,
        "model_family": "NEXT_ACTION", "model_component": "PerPropertyTimeWindowEstimatorV1",
        "model_version": estimator.model_version, "feature_version": estimator.feature_version,
        "dataset_version": dataset_version, "source_snapshot_checksum": source_snapshot_checksum,
        "feature_artifact_checksum": feature_artifact_checksum, "algorithm": "XGBRegressor",
        "model_metrics": estimator.model_metrics, "baseline_metrics": estimator.baseline_metrics,
        "training_result": training_result, "lifecycle_status": "TRAINED",
        "artifact_checksum": _sha(model_path), "timing_evaluation_checksum": _sha(timing_evaluation),
        "feature_schema_checksum": _sha(feature_schema),
        "xgboost_version": training_result.get("xgboost_version"),
        "sklearn_version": None,
        "scipy_version": None,
        "random_seed": getattr(estimator, "random_seed", None),
        "checksums": {
            "model": _sha(model_path),
            "feature_schema": _sha(feature_schema),
            "timing_evaluation": _sha(timing_evaluation),
        },
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    if metadata_extra:
        payload.update(metadata_extra)
    (destination / "time_estimator.metadata.json").write_text(json.dumps(payload, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    metadata_path = destination / "time_estimator.metadata.json"
    metadata_checksum = _sha(metadata_path)
    (destination / "time_estimator.metadata.sha256").write_text(metadata_checksum + "\n", encoding="utf-8")
    return {
        "path": str(model_path), "artifact_checksum": payload["artifact_checksum"],
        "metadata_path": str(metadata_path), "metadata_checksum": metadata_checksum,
    }


def update_time_estimator_artifact_metadata(root: Path, updates: dict) -> None:
    metadata = Path(root) / "time_estimator.metadata.json"
    if not metadata.exists():
        raise ModelRegistryError("TIME_MODEL_METADATA_NOT_FOUND")
    _rewrite_metadata(metadata, updates, checksum_name="time_estimator.metadata.sha256")


def load_time_estimator_artifact(root: Path, property_id_pseudo: str, *,
                                 expected_feature_version: str = "next_action_features_v1",
                                 expected_feature_artifact_checksum: str | None = None,
                                 expected_source_snapshot_checksum: str | None = None):
    """Reload a timing artifact with the same property/checksum guards as the ranker."""
    destination = registry_path(root, property_id_pseudo)
    try:
        metadata = json.loads((destination / "time_estimator.metadata.json").read_text(encoding="utf-8"))
        schema = json.loads((destination / "time_feature_schema.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ModelRegistryError("TIME_MODEL_ARTIFACT_NOT_FOUND") from error
    if metadata.get("property_id_pseudo") != property_id_pseudo:
        raise ModelRegistryError("PROPERTY_SCOPE_MISMATCH")
    if metadata.get("feature_version") != expected_feature_version:
        raise ModelRegistryError("FEATURE_VERSION_MISMATCH")
    if expected_feature_artifact_checksum is not None and metadata.get("feature_artifact_checksum") != expected_feature_artifact_checksum:
        raise ModelRegistryError("FEATURE_ARTIFACT_CHECKSUM_MISMATCH")
    if expected_source_snapshot_checksum is not None and metadata.get("source_snapshot_checksum") != expected_source_snapshot_checksum:
        raise ModelRegistryError("SOURCE_SNAPSHOT_CHECKSUM_MISMATCH")
    checksums = metadata.get("checksums", {})
    metadata_digest_path = destination / "time_estimator.metadata.sha256"
    if not metadata_digest_path.exists() or metadata_digest_path.read_text(encoding="utf-8").strip() != _sha(destination / "time_estimator.metadata.json"):
        raise ModelRegistryError("TIME_METADATA_CHECKSUM_MISMATCH")
    if checksums.get("model") != _sha(destination / "time_estimator.json"):
        raise ModelRegistryError("TIME_MODEL_ARTIFACT_CHECKSUM_MISMATCH")
    if checksums.get("feature_schema") != _sha(destination / "time_feature_schema.json"):
        raise ModelRegistryError("TIME_FEATURE_SCHEMA_CHECKSUM_MISMATCH")
    if checksums.get("timing_evaluation") != _sha(destination / "timing_evaluation.json"):
        raise ModelRegistryError("TIMING_EVALUATION_CHECKSUM_MISMATCH")
    try:
        from xgboost import XGBRegressor
    except ImportError as error:
        raise ModelRegistryError("MODEL_DEPENDENCY_MISSING") from error
    from casahost_ml.models.encoding import DeterministicFeatureEncoder
    from casahost_ml.models.timing import PerPropertyTimeWindowEstimatorV1
    estimator = PerPropertyTimeWindowEstimatorV1(property_id_pseudo=property_id_pseudo, feature_version=expected_feature_version)
    encoder_payload = schema.get("encoding")
    if not encoder_payload:
        raise ModelRegistryError("TIME_FEATURE_SCHEMA_INVALID")
    estimator.encoder = DeterministicFeatureEncoder.from_dict(encoder_payload)
    estimator.model = XGBRegressor()
    estimator.model.load_model(str(destination / "time_estimator.json"))
    estimator.training_status = metadata.get("lifecycle_status", "TRAINED")
    estimator.model_metrics = metadata.get("model_metrics", {})
    estimator.baseline_metrics = metadata.get("baseline_metrics", {})
    return estimator
