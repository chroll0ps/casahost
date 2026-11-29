from pathlib import Path

from fastapi.testclient import TestClient

from casahost_ml.api.app import create_app
from casahost_ml.api.config import ServiceConfig
from casahost_ml.api.tracing import extract_parent


def test_w3c_traceparent_is_received_and_child_trace_is_returned():
    trace_id = "0123456789abcdef0123456789abcdef"
    parent_id = "0123456789abcdef"
    traceparent = f"00-{trace_id}-{parent_id}-01"
    with TestClient(create_app(ServiceConfig(service_token="token", model_root=Path("."), recommendation_root=Path(".")))) as api:
        response = api.get("/health/live", headers={"traceparent": traceparent})
    assert response.status_code == 200
    assert response.headers.get("x-trace-id") == trace_id
    assert extract_parent({"traceparent": traceparent}) is not None
