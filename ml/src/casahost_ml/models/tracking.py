from __future__ import annotations

"""Optional MLflow integration with no credential-bearing defaults."""

from pathlib import Path
from typing import Mapping


def log_mlflow_run(*, tracking_uri: str | None, experiment_name: str, property_id_pseudo: str,
                   params: Mapping[str, object], metrics: Mapping[str, float], artifacts: Mapping[str, Path] | None = None,
                   component: str = "action_ranker", target_taxonomy_version: str = "next_action_identity_v2") -> dict:
    if not tracking_uri:
        return {"status": "NOT_RUN", "reason": "NO_TRACKING_URI", "experiment": experiment_name,
                "component": component, "target_taxonomy_version": target_taxonomy_version,
                "property_scoped": True}
    try:
        import mlflow
    except ImportError:
        return {"status": "NOT_RUN", "reason": "MLFLOW_NOT_INSTALLED", "experiment": experiment_name,
                "component": component, "target_taxonomy_version": target_taxonomy_version,
                "property_scoped": True}
    mlflow.set_tracking_uri(tracking_uri)
    mlflow.set_experiment(experiment_name)
    with mlflow.start_run(run_name=f"property_{property_id_pseudo}") as run:
        safe_params = {str(key): str(value)[:500] for key, value in params.items() if "password" not in str(key).lower() and "token" not in str(key).lower()}
        safe_params.update({"component": component, "target_taxonomy_version": target_taxonomy_version})
        mlflow.log_params(safe_params)
        mlflow.log_metrics({str(key): float(value) for key, value in metrics.items() if isinstance(value, (int, float))})
        for name, path in (artifacts or {}).items():
            mlflow.log_artifact(str(path), artifact_path=name)
        return {"status": "PASS", "run_id": run.info.run_id, "experiment": experiment_name}
