from __future__ import annotations

"""Validation helpers for immutable feature artifacts."""

import hashlib
import json
from pathlib import Path

import pyarrow.parquet as pq

from casahost_ml.features.builders import FeatureBuildError
from casahost_ml.features.contracts import (
    FeatureManifest,
    next_action_arrow_schema,
    schedule_opportunity_arrow_schema,
    schema_checksum,
)


def read_feature_artifact(path: Path, metadata_path: Path | None = None) -> tuple[object, FeatureManifest]:
    path = Path(path)
    metadata_path = metadata_path or path.with_suffix(".metadata.json")
    try:
        manifest = FeatureManifest.model_validate(json.loads(metadata_path.read_text(encoding="utf-8")))
    except Exception as error:
        raise FeatureBuildError("FEATURE_MANIFEST_INVALID") from error
    table = pq.read_table(path)
    expected = next_action_arrow_schema() if manifest.feature_family == "NEXT_ACTION" else schedule_opportunity_arrow_schema()
    if table.schema != expected:
        raise FeatureBuildError("FEATURE_SCHEMA_MISMATCH")
    if len(table) != manifest.row_count:
        raise FeatureBuildError("FEATURE_ROW_COUNT_MISMATCH")
    if schema_checksum(table.schema) != manifest.schema_checksum:
        raise FeatureBuildError("FEATURE_SCHEMA_CHECKSUM_MISMATCH")
    content_checksum = hashlib.sha256(path.read_bytes()).hexdigest()
    if content_checksum != manifest.content_checksum:
        raise FeatureBuildError("FEATURE_CONTENT_CHECKSUM_MISMATCH")
    if any(value != manifest.property_id_pseudo for value in table.column("property_id_pseudo").to_pylist()):
        raise FeatureBuildError("PROPERTY_ISOLATION_VIOLATION")
    return table, manifest


__all__ = ["read_feature_artifact"]
