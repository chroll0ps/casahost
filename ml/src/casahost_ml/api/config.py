from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class ServiceConfig:
    """Typed, environment-backed configuration for the private API."""

    environment: str = "development"
    service_token: str | None = None
    model_root: Path = Path("models")
    recommendation_root: Path = Path("models")
    cache_max_size: int = 32
    max_concurrent_requests: int = 16
    inference_timeout_seconds: float = 10.0
    log_level: str = "INFO"
    mlflow_tracking_uri: str | None = None

    @classmethod
    def from_env(cls) -> "ServiceConfig":
        def path(name: str, fallback: str) -> Path:
            return Path(os.getenv(name, fallback)).expanduser()

        def positive(name: str, fallback: int) -> int:
            raw = os.getenv(name)
            if raw is None:
                return fallback
            try:
                value = int(raw)
            except ValueError:
                return 0
            return value

        def positive_float(name: str, fallback: float) -> float:
            raw = os.getenv(name)
            if raw is None:
                return fallback
            try:
                return float(raw)
            except ValueError:
                return 0.0

        root = path("CASAHOST_ML_MODEL_ROOT", "models")
        return cls(
            environment=os.getenv("CASAHOST_ML_SERVICE_ENV", "development"),
            service_token=os.getenv("CASAHOST_ML_SERVICE_TOKEN") or None,
            model_root=root,
            recommendation_root=path("CASAHOST_ML_RECOMMENDATION_ROOT", str(root)),
            cache_max_size=positive("CASAHOST_ML_MODEL_CACHE_MAX_SIZE", 32),
            max_concurrent_requests=positive("CASAHOST_ML_MAX_CONCURRENT_REQUESTS", 16),
            inference_timeout_seconds=positive_float("CASAHOST_ML_INFERENCE_TIMEOUT_SECONDS", 10.0),
            log_level=os.getenv("CASAHOST_ML_LOG_LEVEL", "INFO"),
            mlflow_tracking_uri=os.getenv("CASAHOST_ML_MLFLOW_TRACKING_URI") or None,
        )

    def validation_issues(self) -> list[str]:
        issues: list[str] = []
        if not self.service_token:
            issues.append("SERVICE_TOKEN_MISSING")
        if self.cache_max_size <= 0:
            issues.append("CACHE_MAX_SIZE_INVALID")
        if self.max_concurrent_requests <= 0:
            issues.append("MAX_CONCURRENT_REQUESTS_INVALID")
        if self.inference_timeout_seconds <= 0:
            issues.append("INFERENCE_TIMEOUT_INVALID")
        if not self.model_root.exists():
            issues.append("MODEL_REGISTRY_ROOT_MISSING")
        elif not self.model_root.is_dir():
            issues.append("MODEL_REGISTRY_ROOT_INVALID")
        if not self.recommendation_root.exists():
            issues.append("RECOMMENDATION_REGISTRY_ROOT_MISSING")
        elif not self.recommendation_root.is_dir():
            issues.append("RECOMMENDATION_REGISTRY_ROOT_INVALID")
        return issues
