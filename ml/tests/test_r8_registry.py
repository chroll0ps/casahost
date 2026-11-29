from pathlib import Path

from casahost_ml.api.registry import CachedModelRegistry


def test_registry_is_bounded_lru_and_does_not_expose_paths(monkeypatch, tmp_path):
    calls: list[str] = []

    def fake_loader(root: Path, property_id: str):
        calls.append(property_id)
        return {"property": property_id}

    monkeypatch.setattr("casahost_ml.api.registry.load_ranker_artifact", fake_loader)
    registry = CachedModelRegistry(tmp_path, tmp_path, max_size=1)
    assert registry._cached("next_action", "p1", lambda: fake_loader(tmp_path, "p1")) == {"property": "p1"}
    assert registry._cached("next_action", "p1", lambda: fake_loader(tmp_path, "p1")) == {"property": "p1"}
    assert registry._cached("next_action", "p2", lambda: fake_loader(tmp_path, "p2")) == {"property": "p2"}
    assert len(registry._cache) == 1
    assert calls == ["p1", "p2"]


def test_status_reports_frozen_component_lifecycle(tmp_path):
    registry = CachedModelRegistry(tmp_path, tmp_path)
    statuses = {item["component"]: item["status"] for item in registry.status("pseudonymous")}
    assert statuses["ACTION_RANKER"] == "DATA_NOT_READY"
    assert statuses["TIMING"] == "FAILED_VALIDATION"
    assert statuses["PARAMETER"] == "DATA_NOT_READY"
    assert statuses["SCHEDULE_OPPORTUNITY"] == "DATA_NOT_READY"
