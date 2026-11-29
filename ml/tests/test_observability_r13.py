from __future__ import annotations

import json
from pathlib import Path

import pandas as pd
from fastapi.testclient import TestClient

from casahost_ml.api.app import create_app
from casahost_ml.api.config import ServiceConfig
from casahost_ml.api.metrics import metric_label_names
from casahost_ml.observability import (
    audit_metric_cardinality,
    drift_to_r12_trigger,
    evaluate_evidently_drift,
    real_property_monitoring,
)


PROPERTY = "pro_765e60a22d9cf236aff0b77f"
ROOT = Path(__file__).parents[1]


def test_metric_labels_are_bounded_and_no_property_ids():
    result = audit_metric_cardinality(metric_label_names())
    assert result["status"] == "PASS", result
    assert all("property" not in labels for labels in metric_label_names().values())


def test_metrics_route_normalizes_property_path_and_keeps_auth():
    with TestClient(create_app(ServiceConfig(service_token="token", model_root=Path("."), recommendation_root=Path(".")))) as api:
        denied = api.get("/metrics")
        assert denied.status_code == 401
        api.get("/internal/v1/properties/probe/models/status", headers={"Authorization": "Bearer token"})
        api.get("/unexpected/opaque-request-id-123", headers={"Authorization": "Bearer token"})
        response = api.get("/metrics", headers={"Authorization": "Bearer token"})
        assert response.status_code == 200
        assert "ml_http_requests_total" in response.text
        assert 'route="/internal/v1/properties/{property}' in response.text
        assert 'route="other"' in response.text
        assert "opaque-request-id-123" not in response.text
        assert "password" not in response.text.lower()
        assert "authorization" not in response.text.lower()
        assert "traceparent" not in response.text.lower()


def test_evidently_fixture_runs_and_real_empty_window_abstains(tmp_path: Path):
    reference = pd.DataFrame({"feature": list(range(30)), "confidence": [0.8] * 30})
    current = pd.DataFrame({"feature": list(range(30, 60)), "confidence": [0.8] * 30})
    report = evaluate_evidently_drift(
        reference, current, property_id_pseudo="test-property", model_version="test-v1",
        output_json=tmp_path / "evidently.json",
    )
    assert report["evidently_version"] == "0.7.23"
    assert report["status"] in {"STABLE", "POTENTIAL_DRIFT", "SIGNIFICANT_DRIFT"}
    assert (tmp_path / "evidently.json").is_file()
    empty = evaluate_evidently_drift(reference.head(0), current, property_id_pseudo=PROPERTY, model_version="v1")
    assert empty["status"] == "INSUFFICIENT_DATA"


def test_drift_signal_does_not_trigger_retraining():
    signal = drift_to_r12_trigger({"status": "POTENTIAL_DRIFT"})
    assert signal["signal"] == "POTENTIAL_DRIFT"
    assert signal["automatic_retraining"] is False


def test_evidently_failure_is_isolated_from_runtime():
    diagnostic = evaluate_evidently_drift(
        {"not": "a dataframe"}, {"still": "not a dataframe"},
        property_id_pseudo=PROPERTY, model_version="v1", minimum_observations=1,
    )
    assert diagnostic["status"] == "NO_SIGNAL"
    assert diagnostic["runtime_error"] in {"AttributeError", "TypeError"}


def test_real_property_monitoring_is_artifact_backed_and_zero_safe(tmp_path: Path):
    payload = {
        "property_id_pseudo": PROPERTY,
        "status": "DATA_COLLECTION_CONTINUES",
        "families": {
            "NEXT_ACTION_RANKER": {"status": "SKIPPED_NO_MEANINGFUL_NEW_DATA", "training_attempted": False},
        },
    }
    (tmp_path / "r12.1-prefect-dry-run.json").write_text(json.dumps(payload), encoding="utf-8")
    report = real_property_monitoring(tmp_path, PROPERTY)
    assert report["r10_qualification"] == "COLLECTING"
    assert report["shadow_observations"] == 0
    assert report["drift"] == "INSUFFICIENT_DATA"
    assert report["operational_database_modified"] is False
