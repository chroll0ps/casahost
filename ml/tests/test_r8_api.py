from __future__ import annotations

import json
import shutil
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient

from casahost_ml.api.app import create_app
from casahost_ml.api.config import ServiceConfig
from casahost_ml.api.services import InferenceService
from casahost_ml.features.artifacts import read_feature_artifact
from casahost_ml.models.encoding import FEATURE_NAMES
from casahost_ml.models.contracts import NextActionPredictionV1, PredictionDecision, PredictedAction
from casahost_ml.models.recommendation import ScheduleOpportunityPredictionV1


PROPERTY = "pro_765e60a22d9cf236aff0b77f"
ROOT = Path(__file__).parents[1]
MODEL_ROOT = ROOT / "artifacts" / "r5_3-final2"
RECOMMENDATION_ROOT = ROOT / "artifacts" / "r4-real"


def client() -> TestClient:
    return TestClient(create_app(ServiceConfig(
        service_token="test-internal-token", model_root=MODEL_ROOT,
        recommendation_root=RECOMMENDATION_ROOT, cache_max_size=2,
    )))


def feature_context() -> dict:
    table, _ = read_feature_artifact(ROOT / "artifacts" / "r4-real-2" / "next_action_features_v1.parquet")
    row = table.slice(0, 1).to_pylist()[0]
    result = {key: row[key] for key in FEATURE_NAMES if key in row}
    result["feature_row_id"] = row["feature_row_id"]
    result["observation_cutoff_utc"] = row["observation_cutoff_utc"].isoformat()
    return result


def headers() -> dict[str, str]:
    return {"Authorization": "Bearer test-internal-token", "X-Correlation-ID": "test-correlation"}


def test_liveness_readiness_and_authentication():
    with client() as api:
        assert api.get("/health/live").json()["status"] == "LIVE"
        assert api.get("/health/ready").status_code == 200
        assert api.get(f"/internal/v1/properties/{PROPERTY}/models/status").status_code == 401


def test_real_property_prediction_is_normal_abstention_and_cacheable():
    with client() as api:
        response = api.post(
            f"/internal/v1/properties/{PROPERTY}/predictions/next-action",
            headers=headers(), json={"feature_context": feature_context()},
        )
        assert response.status_code == 200
        body = response.json()
        assert body["property_id_pseudo"] == PROPERTY
        assert body["prediction_decision"] == "ABSTAIN"
        assert body["abstention_reason"] == "LOW_CONFIDENCE"
        assert body["parameter_status"] == "DATA_NOT_READY"
        assert body["timing_source"] == "NOT_AVAILABLE"
        assert response.headers["x-correlation-id"] == "test-correlation"


def test_recommendation_data_not_ready_is_http_200():
    with client() as api:
        response = api.post(
            f"/internal/v1/properties/{PROPERTY}/recommendations/schedule-opportunity",
            headers=headers(), json={},
        )
        assert response.status_code == 200
        assert response.json()["status"] == "DATA_NOT_READY"
        assert response.json()["recommendations"] == []


def test_property_isolation_and_forbidden_feature_fields():
    with client() as api:
        mismatch = api.post(
            f"/internal/v1/properties/{PROPERTY}/predictions/next-action",
            headers=headers(), json={"feature_context": {"property_id_pseudo": "other"}},
        )
        assert mismatch.status_code == 422
        secret = api.post(
            f"/internal/v1/properties/{PROPERTY}/predictions/next-action",
            headers=headers(), json={"feature_context": {"password": "not-returned"}},
        )
        assert secret.status_code == 422
        assert "not-returned" not in secret.text


def test_personalized_decision_uses_frozen_policy_and_returns_abstention():
    with client() as api:
        response = api.post(
            f"/internal/v1/properties/{PROPERTY}/decisions/personalized",
            headers=headers(), json={
                "decision_type": "NEXT_ACTION_INSIGHT",
                "intelligence": {"prediction_decision": "ABSTAIN", "abstention_reason": "LOW_CONFIDENCE", "model_score": 0.2},
                "source_type": "XGBOOST_ACTION_RANKER", "source_model_family": "NEXT_ACTION",
                "source_model_version": "next_action_ranker_v1", "source_component_status": "VALIDATED",
                "source_feature_version": "next_action_features_v1", "evidence_quality": "REAL",
            },
        )
        assert response.status_code == 200
        assert response.json()["result"]["decision"] == "ABSTAIN"


def test_metrics_are_authenticated_and_prometheus_compatible():
    with client() as api:
        assert api.get("/metrics").status_code == 401
        response = api.get("/metrics", headers=headers())
        assert response.status_code == 200
        assert "ml_http_requests_total" in response.text


def test_corrupted_artifact_fails_closed_without_traceback(tmp_path):
    copied = tmp_path / "models"
    shutil.copytree(MODEL_ROOT, copied)
    metadata = copied / "next-action" / f"property_{PROPERTY}" / "model_v1" / "metadata.json"
    payload = json.loads(metadata.read_text(encoding="utf-8"))
    payload["feature_version"] = "tampered"
    metadata.write_text(json.dumps(payload), encoding="utf-8")
    config = ServiceConfig(service_token="test-internal-token", model_root=copied, recommendation_root=copied)
    with TestClient(create_app(config)) as api:
        response = api.post(
            f"/internal/v1/properties/{PROPERTY}/predictions/next-action",
            headers=headers(), json={"feature_context": feature_context()},
        )
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "MODEL_ARTIFACT_INVALID"
        assert "Traceback" not in response.text


class _TestOnlyRanker:
    training_status = "VALIDATED"

    def predict_one(self, context):
        return NextActionPredictionV1(
            property_id_pseudo=PROPERTY, prediction_id="test-predict", observation_cutoff_utc=context["observation_cutoff_utc"],
            predicted_action=PredictedAction(device_id_pseudo="dev_test", device_type="LIGHT", capability="TURN_ON", normalized_action="ON"),
            class_rank=1, model_score=0.91, prediction_decision=PredictionDecision.PREDICT,
            model_version="test_only_ranker", feature_version="next_action_features_v1",
            generated_at=datetime.now(timezone.utc),
        )


class _TestOnlyRecommendation:
    training_status = "VALIDATED"

    def predict(self, row, **kwargs):
        return ScheduleOpportunityPredictionV1(
            property_id_pseudo=PROPERTY, candidate_id="candidate-test", device_id_pseudo="dev_test",
            capability="TURN_ON", normalized_action="ON", representative_local_time="19:00",
            routine_strength=0.9, prediction_decision="RECOMMEND", model_score=0.88,
            observation_window_start=date(2026, 8, 1), observation_window_end=date(2026, 8, 15),
            explanation_factors={"observed_on_n_days": 8}, model_version="test_only_schedule",
            feature_version="schedule_opportunity_features_v1", generated_at=datetime.now(timezone.utc),
        )


class _TestOnlyRegistry:
    def action_available(self, property_id):
        return property_id == PROPERTY

    def recommendation_available(self, property_id):
        return property_id == PROPERTY

    def action_ranker(self, property_id):
        return _TestOnlyRanker()

    def recommendation_model(self, property_id):
        return _TestOnlyRecommendation()

    def status(self, property_id):
        return [{"component": "ACTION_RANKER", "status": "VALIDATED"}]


def test_test_only_fixtures_cover_predict_surface_suppress_and_recommendation():
    service = InferenceService(_TestOnlyRegistry())
    config = ServiceConfig(service_token="test-internal-token", model_root=Path("."), recommendation_root=Path("."))
    with TestClient(create_app(config, service=service)) as api:
        prediction = api.post(
            f"/internal/v1/properties/{PROPERTY}/predictions/next-action", headers=headers(),
            json={"feature_context": {"observation_cutoff_utc": "2026-08-26T22:37:24+00:00"}},
        )
        assert prediction.status_code == 200 and prediction.json()["prediction_decision"] == "PREDICT"
        intelligence = prediction.json()
        intelligence["predicted_action"] = {"device_id_pseudo": "dev_test", "capability": "TURN_ON", "normalized_action": "ON"}
        decision = api.post(
            f"/internal/v1/properties/{PROPERTY}/decisions/personalized", headers=headers(),
            json={"decision_type": "NEXT_ACTION_INSIGHT", "intelligence": intelligence,
                  "source_type": "XGBOOST_ACTION_RANKER", "source_model_family": "NEXT_ACTION",
                  "source_model_version": "test_only_ranker", "source_component_status": "VALIDATED",
                  "source_feature_version": "next_action_features_v1"},
        )
        assert decision.status_code == 200 and decision.json()["result"]["decision"] == "SURFACE"
        suppressed = api.post(
            f"/internal/v1/properties/{PROPERTY}/decisions/personalized", headers=headers(),
            json={"decision_type": "NEXT_ACTION_INSIGHT", "intelligence": intelligence,
                  "source_type": "XGBOOST_ACTION_RANKER", "source_model_family": "NEXT_ACTION",
                  "source_model_version": "test_only_ranker", "source_component_status": "VALIDATED",
                  "source_feature_version": "next_action_features_v1", "cooldown_active": True},
        )
        assert suppressed.status_code == 200 and suppressed.json()["result"]["decision"] == "SUPPRESS"
        candidate = {
            "candidate_id": "candidate-test", "property_id_pseudo": PROPERTY, "device_id_pseudo": "dev_test",
            "capability": "TURN_ON", "normalized_action": "ON", "property_timezone": "Africa/Casablanca",
            "occurrence_count": 8, "distinct_local_days": 8, "representative_local_time": "19:00",
            "circular_time_dispersion_minutes": 4.0, "occurrence_ratio": 0.8, "days_since_last_occurrence": 1,
            "recent_occurrence_count": 4, "weekday_consistency": 0.8, "weekend_consistency": 0.8,
            "recent_vs_historical_frequency": 1.0, "routine_strength": 0.9, "observation_window_days": 15,
            "eligibility_state": "ELIGIBLE", "observation_window_start": "2026-08-01",
            "observation_window_end": "2026-08-15",
        }
        recommendation = api.post(
            f"/internal/v1/properties/{PROPERTY}/recommendations/schedule-opportunity", headers=headers(),
            json={"candidate": candidate},
        )
        assert recommendation.status_code == 200 and recommendation.json()["status"] == "READY"


def test_test_only_concurrent_inference_is_isolated():
    service = InferenceService(_TestOnlyRegistry())
    from casahost_ml.api.schemas.prediction import NextActionInferenceRequestV1
    request = NextActionInferenceRequestV1(feature_context={"observation_cutoff_utc": "2026-08-26T22:37:24+00:00"})
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: service.predict_next_action(PROPERTY, request), range(8)))
    assert len(results) == 8
    assert {result.prediction_id for result in results} == {"test-predict"}


def test_test_only_unsupported_action_abstains_safely():
    service = InferenceService(_TestOnlyRegistry())
    config = ServiceConfig(service_token="test-internal-token", model_root=Path("."), recommendation_root=Path("."))
    with TestClient(create_app(config, service=service)) as api:
        response = api.post(
            f"/internal/v1/properties/{PROPERTY}/decisions/personalized", headers=headers(),
            json={"decision_type": "NEXT_ACTION_INSIGHT",
                  "intelligence": {"prediction_decision": "PREDICT", "model_score": 0.95,
                                    "predicted_action": {"device_id_pseudo": "dev_test", "capability": "UNKNOWN", "normalized_action": "DO"}},
                  "source_type": "XGBOOST_ACTION_RANKER", "source_model_family": "NEXT_ACTION",
                  "source_model_version": "test_only_ranker", "source_component_status": "VALIDATED",
                  "source_feature_version": "next_action_features_v1"},
        )
        assert response.status_code == 200
        assert response.json()["result"]["decision"] == "ABSTAIN"
        assert response.json()["result"]["abstention_reason"] == "UNSUPPORTED_CAPABILITY"
