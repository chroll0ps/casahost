from __future__ import annotations

import hashlib
import json
import threading
from time import perf_counter
from collections import OrderedDict
from pathlib import Path
from typing import Any

from casahost_ml.models.registry import ModelRegistryError, load_ranker_artifact, registry_path
from casahost_ml.models.recommendation_registry import (
    load_recommendation_artifact,
    recommendation_registry_path,
)
from casahost_ml.models.taxonomy import TARGET_TAXONOMY_VERSION

from .errors import ApiError
from .metrics import ARTIFACT_VALIDATION_FAILURES, CACHE_HITS, CACHE_MISSES, MODEL_LOAD_DURATION, MODEL_LOADS
from .tracing import span


class CachedModelRegistry:
    """Small bounded, process-local cache over the immutable artifact registry."""

    def __init__(self, model_root: Path, recommendation_root: Path, max_size: int = 32):
        self.model_root = Path(model_root)
        self.recommendation_root = Path(recommendation_root)
        self.max_size = max_size
        self._cache: OrderedDict[tuple[str, str, str, str], Any] = OrderedDict()
        self._lock = threading.RLock()

    def _cached(self, family: str, property_id: str, loader, *, model_version: str = "current", component: str = "default"):  # type: ignore[no-untyped-def]
        key = (family, property_id, model_version, component)
        with self._lock:
            if key in self._cache:
                CACHE_HITS.labels(family).inc()
                value = self._cache.pop(key)
                self._cache[key] = value
                return value
            CACHE_MISSES.labels(family).inc()
        started = perf_counter()
        try:
            with span("ml.model_registry.lookup", {"model_family": family}):
                value = loader()
        except (ModelRegistryError, ValueError) as exc:
            MODEL_LOADS.labels(family, "failure").inc()
            MODEL_LOAD_DURATION.labels(family).observe(perf_counter() - started)
            ARTIFACT_VALIDATION_FAILURES.labels(family).inc()
            code = getattr(exc, "code", str(exc))
            if code == "MODEL_ARTIFACT_NOT_FOUND":
                raise ApiError("MODEL_NOT_FOUND", "No validated model is available for this property.", 503)
            raise ApiError("MODEL_ARTIFACT_INVALID", "The validated model artifact could not be loaded.", 503)
        with self._lock:
            self._cache[key] = value
            self._cache.move_to_end(key)
            while len(self._cache) > self.max_size:
                self._cache.popitem(last=False)
        MODEL_LOADS.labels(family, "success").inc()
        MODEL_LOAD_DURATION.labels(family).observe(perf_counter() - started)
        return value

    def action_ranker(self, property_id: str):
        ranker = self._cached(
            "next_action", property_id, lambda: load_ranker_artifact(self.model_root, property_id),
            model_version=self._artifact_version(self.model_root, property_id, "next-action"), component="action_ranker",
        )
        if getattr(ranker, "training_status", None) not in {"TRAINED", "VALIDATED"}:
            raise ApiError("MODEL_NOT_READY", "The action model is not lifecycle-eligible.", 503)
        return ranker

    def recommendation_model(self, property_id: str):
        model = self._cached(
            "schedule_opportunity", property_id, lambda: load_recommendation_artifact(self.recommendation_root, property_id),
            model_version=self._artifact_version(self.recommendation_root, property_id, "schedule-opportunity"), component="recommendation",
        )
        if getattr(model, "training_status", None) not in {"TRAINED", "VALIDATED"}:
            raise ApiError("MODEL_NOT_READY", "The recommendation model is not lifecycle-eligible.", 503)
        return model

    def _artifact_version(self, root: Path, property_id: str, family_dir: str) -> str:
        path = root / family_dir / f"property_{property_id}" / "model_v1" / "metadata.json"
        try:
            return hashlib.sha256(path.read_bytes()).hexdigest()
        except OSError:
            return "missing"

    def action_available(self, property_id: str) -> bool:
        return (registry_path(self.model_root, property_id) / "metadata.json").is_file()

    def recommendation_available(self, property_id: str) -> bool:
        return (recommendation_registry_path(self.recommendation_root, property_id) / "metadata.json").is_file()

    def _metadata(self, path: Path) -> dict[str, Any] | None:
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None

    def status(self, property_id: str) -> list[dict[str, Any]]:
        ranker_meta = self._metadata(registry_path(self.model_root, property_id) / "metadata.json")
        recommendation_meta = self._metadata(recommendation_registry_path(self.recommendation_root, property_id) / "metadata.json")
        ranker = {
            "component": "ACTION_RANKER", "status": (ranker_meta or {}).get("lifecycle_status", "DATA_NOT_READY"),
            "model_version": (ranker_meta or {}).get("model_version"),
            "feature_version": (ranker_meta or {}).get("feature_version"),
            "taxonomy_version": (ranker_meta or {}).get("target_taxonomy_version", TARGET_TAXONOMY_VERSION),
        }
        recommendation = {
            "component": "SCHEDULE_OPPORTUNITY", "status": (recommendation_meta or {}).get("lifecycle_status", "DATA_NOT_READY"),
            "model_version": (recommendation_meta or {}).get("model_version"),
            "feature_version": (recommendation_meta or {}).get("feature_version"),
            "taxonomy_version": (recommendation_meta or {}).get("target_version"),
        }
        return [
            ranker,
            {"component": "TIMING", "status": "FAILED_VALIDATION"},
            {"component": "PARAMETER", "status": "DATA_NOT_READY"},
            recommendation,
        ]
