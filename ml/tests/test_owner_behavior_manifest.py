from pathlib import Path

import pytest

from casahost_ml.config import PipelineConfig
from casahost_ml.extraction.owner_behavior_manifest import load_owner_behavior_manifest
from casahost_ml.extraction.postgres import extract_schedule_events


def test_owner_behavior_manifest_is_pending_and_checksummed():
    path = Path(__file__).parents[1] / "discovery" / "owner_behavior_validation_manifest.v1.json"
    manifest = load_owner_behavior_manifest(path)
    assert manifest.review_status == "PENDING_REVIEW"
    assert not manifest.approved_entries()
    assert manifest.content_sha256 == manifest.computed_sha256()


def test_production_rejects_owner_behavior_manifest(tmp_path: Path):
    path = tmp_path / "manifest.json"
    path.write_text((Path(__file__).parents[1] / "discovery" /
                     "owner_behavior_validation_manifest.v1.json").read_text(), encoding="utf-8")
    config = PipelineConfig(database_url="postgresql://invalid", owner_behavior_manifest=path)
    with pytest.raises(ValueError, match="production extraction"):
        extract_schedule_events(config)


def test_owner_behavior_requires_explicit_manifest():
    config = PipelineConfig(database_url="postgresql://invalid",
                             validation_mode="OWNER_BEHAVIOR_VALIDATION")
    with pytest.raises(ValueError, match="requires an explicit review manifest"):
        extract_schedule_events(config)

