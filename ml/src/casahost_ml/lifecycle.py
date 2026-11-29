from __future__ import annotations

"""Controlled, property-scoped model lifecycle orchestration for M10-R12.

This module is deliberately separate from the frozen R5--R11 model and
recommendation code.  It coordinates immutable offline artifacts and records
candidate lifecycle metadata; it never talks to MQTT, controllers, or the
operational database and it never promotes a model to ACTIVE.
"""

import hashlib
import json
import os
import threading
import time
import uuid
from time import perf_counter
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from enum import Enum
from pathlib import Path
from typing import Any, Callable, Iterable, Mapping, Sequence

from casahost_ml.api.metrics import (
    CANDIDATES_REGISTERED, RETRAINING_DURATION, RETRAINING_FLOW_RUNS,
    RETRAINING_LOCK_CONTENTION, RETRAINING_SKIPPED, SHADOW_HANDOFFS,
    TRAINING_ATTEMPTS, TRAINING_FAILURES, TRAINING_SUCCESS, VALIDATION_FAILURES,
)

try:  # Prefect is an optional runtime dependency for lightweight installs.
    from prefect import flow, task
    PREFECT_AVAILABLE = True
except ImportError:  # pragma: no cover - exercised by minimal installations.
    PREFECT_AVAILABLE = False

    def task(fn=None, **_kwargs):
        def decorate(function):
            def wrapped(*args, **kwargs):
                return function(*args, **kwargs)

            wrapped.fn = function
            wrapped.submit = lambda *args, **kwargs: function(*args, **kwargs)
            wrapped.__name__ = function.__name__
            return wrapped

        return decorate(fn) if fn is not None else decorate

    def flow(fn=None, **_kwargs):
        def decorate(function):
            def wrapped(*args, **kwargs):
                return function(*args, **kwargs)

            wrapped.fn = function
            wrapped.__name__ = function.__name__
            return wrapped

        return decorate(fn) if fn is not None else decorate


LIFECYCLE_SCHEMA_VERSION = "model_lifecycle_registry_v1"
RETRAINING_POLICY_VERSION = "per_property_retraining_policy_v1"
ORCHESTRATION_CONTRACT_VERSION = "per_property_retraining_orchestration_v1"
ROLLBACK_CONTRACT_VERSION = "model_rollback_metadata_v1"


class ModelFamily(str, Enum):
    NEXT_ACTION_RANKER = "NEXT_ACTION_RANKER"
    TIME_WINDOW_ESTIMATOR = "TIME_WINDOW_ESTIMATOR"
    ACTION_PARAMETER_ESTIMATOR = "ACTION_PARAMETER_ESTIMATOR"
    SCHEDULE_OPPORTUNITY_MODEL = "SCHEDULE_OPPORTUNITY_MODEL"
    RECOMMENDATION_UTILITY_RANKER = "RECOMMENDATION_UTILITY_RANKER"


class LifecycleState(str, Enum):
    DATA_NOT_READY = "DATA_NOT_READY"
    TRAINING = "TRAINING"
    TRAINED = "TRAINED"
    FAILED_TRAINING = "FAILED_TRAINING"
    FAILED_VALIDATION = "FAILED_VALIDATION"
    VALIDATED = "VALIDATED"
    SHADOW = "SHADOW"
    QUALIFIED = "QUALIFIED"
    REJECTED = "REJECTED"
    RETIRED = "RETIRED"
    ACTIVE = "ACTIVE"  # known for compatibility; R12 never writes it.


class ExecutionStatus(str, Enum):
    READY = "READY"
    SKIPPED_DATA_NOT_READY = "SKIPPED_DATA_NOT_READY"
    SKIPPED_NO_MEANINGFUL_NEW_DATA = "SKIPPED_NO_MEANINGFUL_NEW_DATA"
    SKIPPED_COOLDOWN = "SKIPPED_COOLDOWN"
    SKIPPED_PAUSED = "SKIPPED_PAUSED"
    SKIPPED_ALREADY_RUNNING = "SKIPPED_ALREADY_RUNNING"
    SKIPPED_INACTIVE_PROPERTY = "SKIPPED_INACTIVE_PROPERTY"
    TRAINING = "TRAINING"
    TRAINED = "TRAINED"
    VALIDATED = "VALIDATED"
    SHADOW = "SHADOW"
    TRAINING_FAILED = "TRAINING_FAILED"
    VALIDATION_FAILED = "VALIDATION_FAILED"
    ENVIRONMENT_BLOCKED = "ENVIRONMENT_BLOCKED"
    INFRASTRUCTURE_FAILED = "INFRASTRUCTURE_FAILED"


SUPPORTED_TRIGGER_REASONS = {
    "SCHEDULED_INTERVAL",
    "NEW_DATA_THRESHOLD",
    "READINESS_TRANSITION",
    "MANUAL_ADMIN_TRIGGER",
    "MODEL_STALENESS",
    "DRIFT_SIGNAL",
    "SHADOW_FAILURE_REVIEW",
}


@dataclass(frozen=True)
class RetrainingPolicy:
    policy_version: str = RETRAINING_POLICY_VERSION
    minimum_new_eligible_events: int = 25
    minimum_observation_days: int = 14
    minimum_time_since_training_hours: int = 24
    cooldown_hours: int = 24
    max_parallel_jobs_per_key: int = 1
    optuna_enabled: bool = False
    optuna_max_trials: int = 20
    optuna_timeout_seconds: int = 300

    def __post_init__(self) -> None:
        if self.minimum_new_eligible_events < 1 or self.minimum_observation_days < 1:
            raise ValueError("RETRAINING_POLICY_INVALID")
        if self.minimum_time_since_training_hours < 0 or self.cooldown_hours < 0:
            raise ValueError("RETRAINING_POLICY_INVALID")
        if self.max_parallel_jobs_per_key != 1:
            raise ValueError("ONLY_ONE_TRAINING_JOB_PER_PROPERTY_FAMILY")
        if self.optuna_max_trials < 1 or self.optuna_timeout_seconds < 1:
            raise ValueError("RETRAINING_POLICY_INVALID")


@dataclass(frozen=True)
class SnapshotSelection:
    property_id_pseudo: str
    snapshot_path: str | None
    snapshot_checksum: str | None
    dataset_version: str | None
    schema_version: str | None
    source_watermark: str | None
    row_count: int
    status: str
    reason: str | None = None


@dataclass(frozen=True)
class FeatureSelection:
    property_id_pseudo: str
    feature_path: str | None
    feature_checksum: str | None
    feature_version: str | None
    target_version: str | None
    status: str
    reason: str | None = None


@dataclass(frozen=True)
class ReadinessDecision:
    property_id_pseudo: str
    model_family: str
    status: str
    reason: str | None
    policy_version: str
    gates: dict[str, Any] = field(default_factory=dict)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def logical_run_id(*, property_id_pseudo: str, model_family: str, trigger_reason: str,
                   snapshot_checksum: str | None, feature_checksum: str | None,
                   policy_version: str) -> str:
    value = "|".join((property_id_pseudo, model_family, trigger_reason,
                       snapshot_checksum or "NONE", feature_checksum or "NONE", policy_version))
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:32]


def _atomic_json(path: Path, payload: Mapping[str, Any], *, refuse_existing: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if refuse_existing and path.exists():
        raise ValueError("IMMUTABLE_ARTIFACT_ALREADY_EXISTS")
    temporary = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    temporary.write_text(json.dumps(payload, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
    os.replace(temporary, path)


def _read_json(path: Path) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError("LIFECYCLE_METADATA_INVALID") from error
    if not isinstance(value, dict):
        raise ValueError("LIFECYCLE_METADATA_INVALID")
    return value


def _normalize_family(model_family: str | ModelFamily) -> str:
    value = model_family.value if isinstance(model_family, ModelFamily) else str(model_family)
    if value not in {family.value for family in ModelFamily}:
        raise ValueError("MODEL_FAMILY_UNSUPPORTED")
    return value


def _status_value(value: Any) -> str:
    if isinstance(value, Mapping):
        value = value.get("status") or value.get("readiness") or value.get("lifecycle_status")
    if value is None:
        return "NOT_READY"
    text = str(value).upper()
    if text in {"PASS", "READY", "READY_FOR_MODEL_V1_OFFLINE", "READY_FOR_PRODUCTION_MODEL"}:
        return "READY"
    return text


@task(name="evaluate-readiness", retries=0)
def evaluate_readiness(
    property_id_pseudo: str,
    # Keep the Prefect-facing schema primitive; internal callers may still
    # pass enum values because `_normalize_family` handles both forms.
    model_family: str,
    readiness_report: Mapping[str, Any] | None = None,
    *,
    policy: RetrainingPolicy | None = None,
) -> dict[str, Any]:
    """Evaluate the family-specific frozen gate before any training task."""
    if not property_id_pseudo or not str(property_id_pseudo).strip():
        raise ValueError("PROPERTY_ID_REQUIRED")
    family = _normalize_family(model_family)
    policy = policy or RetrainingPolicy()
    report = dict(readiness_report or {})
    family_keys = {
        ModelFamily.NEXT_ACTION_RANKER.value: ("NEXT_ACTION_MODEL_READINESS_V1", "NEXT_ACTION_RANKER_READINESS"),
        ModelFamily.TIME_WINDOW_ESTIMATOR.value: ("TIME_WINDOW_MODEL_READINESS", "TIME_WINDOW_ESTIMATOR_READINESS"),
        ModelFamily.ACTION_PARAMETER_ESTIMATOR.value: ("ACTION_PARAMETER_MODEL_READINESS",),
        ModelFamily.SCHEDULE_OPPORTUNITY_MODEL.value: (
            "SCHEDULE_RECOMMENDATION_MODEL_READINESS_V1", "SCHEDULE_OPPORTUNITY_MODEL_READINESS",
        ),
        ModelFamily.RECOMMENDATION_UTILITY_RANKER.value: (
            "RECOMMENDATION_FEEDBACK_MODEL_READINESS_V1", "RECOMMENDATION_UTILITY_RANKER_READINESS",
        ),
    }
    selected: Any = report
    for key in family_keys[family]:
        if key in report:
            selected = report[key]
            break
    status = _status_value(selected)
    if status in {"PASS", "READY"}:
        decision = "READY"
        reason = None
    else:
        decision = "NOT_READY"
        reason = str(selected.get("reason") if isinstance(selected, Mapping) else None) or status
    return asdict(ReadinessDecision(
        property_id_pseudo=property_id_pseudo,
        model_family=family,
        status=decision,
        reason=reason,
        policy_version=policy.policy_version,
        gates=dict(selected.get("gates", {})) if isinstance(selected, Mapping) else {},
    ))


@task(name="select-immutable-snapshot", retries=0)
def select_immutable_snapshot(
    property_id_pseudo: str,
    snapshot_path: Path | None,
    metadata_path: Path | None = None,
) -> dict[str, Any]:
    if snapshot_path is None:
        return asdict(SnapshotSelection(property_id_pseudo, None, None, None, None, None, 0, "NOT_SELECTED", "SNAPSHOT_NOT_PROVIDED"))
    snapshot_path = Path(snapshot_path)
    metadata_path = Path(metadata_path) if metadata_path else snapshot_path.with_suffix(".metadata.json")
    if not snapshot_path.is_file() or not metadata_path.is_file():
        return asdict(SnapshotSelection(property_id_pseudo, str(snapshot_path), None, None, None, None, 0, "BLOCKED", "SNAPSHOT_NOT_FOUND"))
    metadata = _read_json(metadata_path)
    if metadata.get("property_id_pseudo") not in (None, property_id_pseudo):
        raise ValueError("PROPERTY_SCOPE_MISMATCH")
    checksum = sha256_file(snapshot_path)
    declared = metadata.get("content_sha256") or metadata.get("artifact_checksum")
    if declared and declared != checksum:
        raise ValueError("SNAPSHOT_CHECKSUM_MISMATCH")
    return asdict(SnapshotSelection(
        property_id_pseudo, str(snapshot_path), checksum,
        metadata.get("dataset_version") or metadata.get("source_dataset_version"),
        metadata.get("schema_version"), metadata.get("source_watermark") or metadata.get("created_at"),
        int(metadata.get("row_count", 0) or 0), "SELECTED",
    ))


@task(name="build-or-select-features", retries=0)
def build_or_select_features(
    property_id_pseudo: str,
    feature_path: Path | None,
    metadata_path: Path | None = None,
) -> dict[str, Any]:
    if feature_path is None:
        return asdict(FeatureSelection(property_id_pseudo, None, None, None, None, "NOT_SELECTED", "FEATURES_NOT_PROVIDED"))
    feature_path = Path(feature_path)
    metadata_path = Path(metadata_path) if metadata_path else feature_path.with_suffix(".metadata.json")
    if not feature_path.is_file() or not metadata_path.is_file():
        return asdict(FeatureSelection(property_id_pseudo, str(feature_path), None, None, None, "BLOCKED", "FEATURES_NOT_FOUND"))
    metadata = _read_json(metadata_path)
    if metadata.get("property_id_pseudo") not in (None, property_id_pseudo):
        raise ValueError("PROPERTY_SCOPE_MISMATCH")
    checksum = sha256_file(feature_path)
    declared = metadata.get("content_checksum") or metadata.get("content_sha256")
    if declared and declared != checksum:
        raise ValueError("FEATURE_CHECKSUM_MISMATCH")
    return asdict(FeatureSelection(
        property_id_pseudo, str(feature_path), checksum,
        metadata.get("feature_version") or metadata.get("schema_version"),
        metadata.get("target_version"), "SELECTED",
    ))


def chronological_validation(rows: Sequence[Mapping[str, Any]], *, holdout_days: int = 7) -> dict[str, Any]:
    """Return deterministic time windows; never randomly shuffles rows."""
    if holdout_days < 1:
        raise ValueError("HOLDOUT_DAYS_INVALID")
    ordered = sorted(rows, key=lambda item: str(item.get("observation_cutoff_utc") or item.get("generated_at") or item.get("occurred_at") or ""))
    if not ordered:
        return {"status": "INSUFFICIENT_EVALUATION_DATA", "train_examples": 0, "validation_examples": 0}
    dates = []
    for row in ordered:
        value = row.get("observation_local_date") or row.get("local_date")
        if value:
            dates.append(str(value))
    unique_dates = sorted(set(dates))
    if len(unique_dates) <= holdout_days:
        return {"status": "INSUFFICIENT_EVALUATION_DATA", "train_examples": 0, "validation_examples": len(ordered), "distinct_days": len(unique_dates)}
    cutoff = unique_dates[-holdout_days]
    train = [row for row in ordered if str(row.get("observation_local_date") or row.get("local_date") or "") < cutoff]
    validation = [row for row in ordered if str(row.get("observation_local_date") or row.get("local_date") or "") >= cutoff]
    return {
        "status": "OK" if train and validation else "INSUFFICIENT_EVALUATION_DATA",
        "train_examples": len(train), "validation_examples": len(validation),
        "distinct_days": len(unique_dates),
        "training_window": {"start": str(train[0].get("observation_cutoff_utc") or train[0].get("generated_at")), "end": str(train[-1].get("observation_cutoff_utc") or train[-1].get("generated_at"))} if train else None,
        "validation_window": {"start": str(validation[0].get("observation_cutoff_utc") or validation[0].get("generated_at")), "end": str(validation[-1].get("observation_cutoff_utc") or validation[-1].get("generated_at"))} if validation else None,
    }


@task(name="train-candidate", retries=0)
def train_candidate(
    property_id_pseudo: str,
    model_family: str | ModelFamily,
    candidate_version: str,
    *,
    snapshot: Mapping[str, Any],
    features: Mapping[str, Any],
    readiness: Mapping[str, Any],
    trigger_reason: str,
    training_policy: RetrainingPolicy | None = None,
    rows: Sequence[Mapping[str, Any]] | None = None,
    test_only: bool = False,
    # Prefect serializes flow parameters when the decorator is evaluated.
    # A callable schema is not representable by Prefect/Pydantic; keep the
    # test-only trainer hook runtime-flexible while preserving its behavior.
    trainer: Any | None = None,
) -> dict[str, Any]:
    family = _normalize_family(model_family)
    policy = training_policy or RetrainingPolicy()
    if readiness.get("status") != "READY":
        return {"status": ExecutionStatus.SKIPPED_DATA_NOT_READY.value, "model_created": False, "reason": readiness.get("reason")}
    if trainer is not None:
        try:
            result = dict(trainer(
                property_id_pseudo=property_id_pseudo, model_family=family,
                candidate_version=candidate_version, snapshot=snapshot,
                features=features, rows=list(rows or []),
            ))
        except (ValueError, OSError, RuntimeError) as error:
            return {"status": ExecutionStatus.TRAINING_FAILED.value, "model_created": False, "reason": type(error).__name__}
        result.setdefault("status", ExecutionStatus.TRAINED.value)
        result.update({"property_id_pseudo": property_id_pseudo, "model_family": family, "candidate_version": candidate_version,
                       "training_policy_version": policy.policy_version, "trigger_reason": trigger_reason})
        return result
    if not test_only:
        return {"status": ExecutionStatus.ENVIRONMENT_BLOCKED.value, "model_created": False, "reason": "TRAINER_NOT_CONFIGURED"}
    return {
        "status": ExecutionStatus.TRAINED.value,
        "model_created": True,
        "test_only": True,
        "property_id_pseudo": property_id_pseudo,
        "model_family": family,
        "candidate_version": candidate_version,
        "training_policy_version": policy.policy_version,
        "trigger_reason": trigger_reason,
        "random_seed": 42,
        "row_count": len(rows or []),
        "artifact_payload": {"test_only": True, "family": family, "rows": len(rows or [])},
    }


@task(name="evaluate-candidate", retries=0)
def evaluate_candidate(
    rows: Sequence[Mapping[str, Any]],
    *,
    candidate_metrics: Mapping[str, Any] | None = None,
    baseline_metrics: Mapping[str, Any] | None = None,
    holdout_days: int = 7,
) -> dict[str, Any]:
    windows = chronological_validation(rows, holdout_days=holdout_days)
    candidate = dict(candidate_metrics or {})
    baseline = dict(baseline_metrics or {})
    if windows.get("status") != "OK":
        return {"status": "INSUFFICIENT_EVALUATION_DATA", "baseline_comparison": "INSUFFICIENT_EVALUATION_DATA", "chronological": windows}
    return {"status": "PASS", "baseline_comparison": compare_baseline(candidate, baseline),
            "candidate_metrics": candidate, "baseline_metrics": baseline, "chronological": windows}


def compare_baseline(candidate_metrics: Mapping[str, Any], baseline_metrics: Mapping[str, Any]) -> str:
    """Compare errors/scores without assuming one metric for every family."""
    for key in ("mae", "mae_minutes", "loss", "log_loss", "error"):
        if key in candidate_metrics and key in baseline_metrics:
            try:
                candidate = float(candidate_metrics[key]); baseline = float(baseline_metrics[key])
            except (TypeError, ValueError):
                continue
            if candidate < baseline:
                return "MODEL_BETTER"
            if candidate > baseline:
                return "BASELINE_BETTER"
            return "NO_MEANINGFUL_IMPROVEMENT"
    for key in ("precision", "macro_f1", "top_1_accuracy", "score"):
        if key in candidate_metrics and key in baseline_metrics:
            try:
                candidate = float(candidate_metrics[key]); baseline = float(baseline_metrics[key])
            except (TypeError, ValueError):
                continue
            if candidate > baseline:
                return "MODEL_BETTER"
            if candidate < baseline:
                return "BASELINE_BETTER"
            return "NO_MEANINGFUL_IMPROVEMENT"
    return "INSUFFICIENT_EVALUATION_DATA"


class TrainingLock:
    """Process-safe atomic lock keyed by exactly one property and family."""

    _thread_locks: dict[str, threading.Lock] = {}
    _thread_guard = threading.Lock()

    def __init__(self, root: Path, property_id_pseudo: str, model_family: str | ModelFamily, timeout_seconds: float = 0.0, stale_after_seconds: float = 21600.0):
        family = _normalize_family(model_family)
        self.key = f"{property_id_pseudo}:{family}"
        self.path = Path(root) / "locks" / (hashlib.sha256(self.key.encode()).hexdigest() + ".lock")
        self.timeout_seconds = timeout_seconds
        self.stale_after_seconds = stale_after_seconds
        self._thread_lock: threading.Lock | None = None
        self._acquired = False

    def __enter__(self) -> "TrainingLock":
        with self._thread_guard:
            self._thread_lock = self._thread_locks.setdefault(self.key, threading.Lock())
        acquired = self._thread_lock.acquire(False) if self.timeout_seconds <= 0 else self._thread_lock.acquire(timeout=self.timeout_seconds)
        if not acquired:
            raise RuntimeError("TRAINING_LOCK_BUSY")
        self.path.parent.mkdir(parents=True, exist_ok=True)
        deadline = time.monotonic() + self.timeout_seconds
        while True:
            try:
                fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
                with os.fdopen(fd, "w", encoding="utf-8") as handle:
                    handle.write(json.dumps({"key": self.key, "created_at": utc_now()}))
                self._acquired = True
                return self
            except FileExistsError:
                try:
                    if time.time() - self.path.stat().st_mtime > self.stale_after_seconds:
                        self.path.unlink(missing_ok=True)
                        continue
                except OSError:
                    pass
                if self.timeout_seconds <= 0 or time.monotonic() >= deadline:
                    self._thread_lock.release()
                    raise RuntimeError("TRAINING_LOCK_BUSY")
                time.sleep(0.05)

    def __exit__(self, exc_type, exc, tb) -> None:
        if self._acquired:
            try:
                self.path.unlink(missing_ok=True)
            finally:
                self._acquired = False
        if self._thread_lock:
            self._thread_lock.release()


class ModelRegistry:
    """Immutable candidate registry separate from serving artifacts."""

    _allowed_transitions = {
        LifecycleState.TRAINED.value: {LifecycleState.VALIDATED.value, LifecycleState.FAILED_VALIDATION.value, LifecycleState.REJECTED.value},
        LifecycleState.VALIDATED.value: {LifecycleState.SHADOW.value, LifecycleState.QUALIFIED.value, LifecycleState.REJECTED.value},
        LifecycleState.SHADOW.value: {LifecycleState.QUALIFIED.value, LifecycleState.REJECTED.value, LifecycleState.RETIRED.value},
        LifecycleState.QUALIFIED.value: {LifecycleState.RETIRED.value},
        LifecycleState.FAILED_TRAINING.value: set(),
        LifecycleState.FAILED_VALIDATION.value: set(),
        LifecycleState.REJECTED.value: set(),
    }

    def __init__(self, root: Path):
        self.root = Path(root)
        self.state_path = self.root / "registry.json"
        self.root.mkdir(parents=True, exist_ok=True)

    def _read(self) -> dict[str, Any]:
        if not self.state_path.exists():
            return {"schema_version": LIFECYCLE_SCHEMA_VERSION, "models": {}, "paused": {}}
        return _read_json(self.state_path)

    def _write(self, state: Mapping[str, Any]) -> None:
        _atomic_json(self.state_path, state)

    def status(self, property_id_pseudo: str, model_family: str | ModelFamily) -> dict[str, Any]:
        family = _normalize_family(model_family)
        return dict(self._read().get("models", {}).get(property_id_pseudo, {}).get(family, {
            "property_id_pseudo": property_id_pseudo, "model_family": family,
            "lifecycle_status": LifecycleState.DATA_NOT_READY.value,
            "candidate_versions": [], "active_version": None, "shadow_version": None,
        }))

    def is_paused(self, property_id_pseudo: str, model_family: str | ModelFamily) -> bool:
        return bool(self._read().get("paused", {}).get(f"{property_id_pseudo}:{_normalize_family(model_family)}", False))

    def set_paused(self, property_id_pseudo: str, model_family: str | ModelFamily, paused: bool) -> dict[str, Any]:
        state = self._read(); state.setdefault("paused", {})[f"{property_id_pseudo}:{_normalize_family(model_family)}"] = paused; self._write(state)
        return self.status(property_id_pseudo, model_family)

    def find_run(self, run_id: str) -> dict[str, Any] | None:
        return self._read().get("runs", {}).get(run_id)

    def record_run(self, run_id: str, result: Mapping[str, Any]) -> None:
        state = self._read()
        state.setdefault("runs", {})[run_id] = dict(result)
        self._write(state)

    def next_version(self, property_id_pseudo: str, model_family: str | ModelFamily) -> str:
        current = self.status(property_id_pseudo, model_family)
        versions = current.get("candidate_versions", [])
        values = []
        for value in versions:
            try: values.append(int(str(value).lstrip("v")))
            except (TypeError, ValueError): pass
        return f"v{max(values, default=0) + 1}"

    def mark_training(self, property_id_pseudo: str, model_family: str | ModelFamily,
                      candidate_version: str, run_id: str) -> dict[str, Any]:
        family = _normalize_family(model_family)
        state = self._read(); current = state.setdefault("models", {}).setdefault(property_id_pseudo, {}).setdefault(family, self.status(property_id_pseudo, family))
        current.update({"lifecycle_status": LifecycleState.TRAINING.value, "training_candidate_version": candidate_version, "training_run_id": run_id, "training_started_at": utc_now()})
        state["models"][property_id_pseudo][family] = current; self._write(state); return dict(current)

    def mark_training_failed(self, property_id_pseudo: str, model_family: str | ModelFamily,
                             candidate_version: str, reason: str) -> dict[str, Any]:
        family = _normalize_family(model_family)
        state = self._read(); current = state.setdefault("models", {}).setdefault(property_id_pseudo, {}).setdefault(family, self.status(property_id_pseudo, family))
        current.update({"lifecycle_status": LifecycleState.FAILED_TRAINING.value, "failed_candidate_version": candidate_version, "failure_reason": reason, "failed_at": utc_now()})
        state["models"][property_id_pseudo][family] = current; self._write(state); return dict(current)

    def register_candidate(self, *, property_id_pseudo: str, model_family: str | ModelFamily,
                           candidate_version: str, candidate_dir: Path, metadata: Mapping[str, Any]) -> dict[str, Any]:
        family = _normalize_family(model_family)
        if metadata.get("property_id_pseudo") != property_id_pseudo or metadata.get("model_family") != family:
            raise ValueError("PROPERTY_SCOPE_MISMATCH")
        target = self.root / f"property_{property_id_pseudo}" / family.lower() / candidate_version
        if target.exists():
            raise ValueError("CANDIDATE_VERSION_ALREADY_EXISTS")
        target.mkdir(parents=True, exist_ok=False)
        for source in Path(candidate_dir).glob("*"):
            if source.is_file():
                target.joinpath(source.name).write_bytes(source.read_bytes())
        payload = dict(metadata); payload.update({"registry_schema_version": LIFECYCLE_SCHEMA_VERSION, "registered_at": utc_now(), "lifecycle_status": payload.get("lifecycle_status", LifecycleState.TRAINED.value)})
        _atomic_json(target / "metadata.json", payload, refuse_existing=True)
        checksums = {path.name: sha256_file(path) for path in target.iterdir() if path.is_file() and path.name != "metadata.sha256"}
        _atomic_json(target / "checksums.json", checksums, refuse_existing=True)
        (target / "metadata.sha256").write_text(sha256_file(target / "metadata.json") + "\n", encoding="utf-8")
        state = self._read(); models = state.setdefault("models", {}); property_models = models.setdefault(property_id_pseudo, {}); current = property_models.setdefault(family, self.status(property_id_pseudo, family))
        current.setdefault("candidate_versions", []).append(candidate_version); current["latest_candidate_version"] = candidate_version; current["lifecycle_status"] = payload["lifecycle_status"]; current["rollback"] = {"previous_active_version": current.get("active_version"), "current_active_version": current.get("active_version"), "candidate_version": candidate_version, "qualification_evidence": payload.get("evaluation_artifact")}; property_models[family] = current; self._write(state)
        return {"status": "PASS", "path": str(target), "candidate_version": candidate_version, "lifecycle_status": payload["lifecycle_status"], "checksums": checksums}

    def transition(self, property_id_pseudo: str, model_family: str | ModelFamily, candidate_version: str, state_name: str) -> dict[str, Any]:
        family = _normalize_family(model_family); state = self._read(); current = state.setdefault("models", {}).setdefault(property_id_pseudo, {}).setdefault(family, self.status(property_id_pseudo, family)); old = current.get("lifecycle_status", LifecycleState.DATA_NOT_READY.value)
        if state_name != old and state_name not in self._allowed_transitions.get(old, set()):
            raise ValueError("INVALID_LIFECYCLE_TRANSITION")
        current["lifecycle_status"] = state_name; current["latest_candidate_version"] = candidate_version
        if state_name == LifecycleState.SHADOW.value: current["shadow_version"] = candidate_version
        if state_name == LifecycleState.QUALIFIED.value: current["qualified_version"] = candidate_version
        # Deliberately no ACTIVE transition method is exposed.
        self._write(state); return dict(current)

    def request_shadow(self, property_id_pseudo: str, model_family: str | ModelFamily, candidate_version: str, evidence: Mapping[str, Any] | None = None) -> dict[str, Any]:
        current = self.transition(property_id_pseudo, model_family, candidate_version, LifecycleState.SHADOW.value)
        payload = {"contract_version": "r10_shadow_handoff_v1", "property_id_pseudo": property_id_pseudo, "model_family": _normalize_family(model_family), "candidate_version": candidate_version, "requested_at": utc_now(), "evidence": dict(evidence or {}), "active_promotion": False}
        path = self.root / f"property_{property_id_pseudo}" / _normalize_family(model_family).lower() / candidate_version / "shadow_handoff.json"; _atomic_json(path, payload, refuse_existing=True)
        return {"status": "PASS", "shadow_handoff": str(path), "active_promotion": False, "registry": current}

    def validate_candidate(self, property_id_pseudo: str, model_family: str | ModelFamily, candidate_version: str) -> dict[str, Any]:
        family = _normalize_family(model_family)
        target = self.root / f"property_{property_id_pseudo}" / family.lower() / candidate_version
        if not target.is_dir():
            raise ValueError("CANDIDATE_NOT_FOUND")
        metadata = _read_json(target / "metadata.json")
        if metadata.get("property_id_pseudo") != property_id_pseudo or metadata.get("model_family") != family:
            raise ValueError("PROPERTY_SCOPE_MISMATCH")
        digest_path = target / "metadata.sha256"
        if not digest_path.is_file() or digest_path.read_text(encoding="utf-8").strip() != sha256_file(target / "metadata.json"):
            raise ValueError("METADATA_CHECKSUM_MISMATCH")
        checksums = _read_json(target / "checksums.json")
        for name, expected in checksums.items():
            path = target / name
            if not path.is_file() or sha256_file(path) != expected:
                raise ValueError("ARTIFACT_CHECKSUM_MISMATCH")
        return {"status": "PASS", "path": str(target), "candidate_version": candidate_version, "property_id_pseudo": property_id_pseudo, "model_family": family}


@task(name="log-mlflow-lifecycle", retries=0)
def log_mlflow_lifecycle(*, tracking_uri: str | None, property_id_pseudo: str, model_family: str, candidate_version: str, metadata: Mapping[str, Any]) -> dict[str, Any]:
    if not tracking_uri:
        return {"status": "NOT_RUN", "reason": "NO_TRACKING_URI", "training_started": False, "property_scoped": True}
    try:
        import mlflow
    except ImportError:
        return {"status": "ENVIRONMENT_BLOCKED", "reason": "MLFLOW_NOT_INSTALLED", "training_started": False, "property_scoped": True}
    mlflow.set_tracking_uri(tracking_uri); mlflow.set_experiment(f"casahost/lifecycle/{model_family}/property_{property_id_pseudo}")
    with mlflow.start_run(run_name=f"{property_id_pseudo}-{model_family}-{candidate_version}") as run:
        params = {key: str(value)[:500] for key, value in metadata.items() if "password" not in key.lower() and "token" not in key.lower()}
        params.update({"property_id_pseudo": property_id_pseudo, "model_family": model_family, "candidate_version": candidate_version, "orchestration_contract_version": ORCHESTRATION_CONTRACT_VERSION})
        mlflow.log_params(params)
        return {"status": "PASS", "run_id": run.info.run_id, "training_started": True, "property_scoped": True}


@task(name="register-candidate", retries=0)
def register_candidate_task(registry: ModelRegistry, *, property_id_pseudo: str, model_family: str,
                            candidate_version: str, candidate_dir: Path, metadata: Mapping[str, Any]) -> dict[str, Any]:
    return registry.register_candidate(property_id_pseudo=property_id_pseudo, model_family=model_family,
                                       candidate_version=candidate_version, candidate_dir=candidate_dir, metadata=metadata)


@task(name="request-shadow-assignment", retries=0)
def request_shadow_assignment_task(registry: ModelRegistry, *, property_id_pseudo: str, model_family: str,
                                   candidate_version: str, evidence: Mapping[str, Any]) -> dict[str, Any]:
    return registry.request_shadow(property_id_pseudo, model_family, candidate_version, evidence)


def _trigger_decision(*, registry: ModelRegistry, property_id_pseudo: str, model_family: str,
                      trigger_reason: str, readiness: Mapping[str, Any], snapshot: Mapping[str, Any],
                      policy: RetrainingPolicy, existing: Mapping[str, Any] | None = None,
                      property_active: bool = True) -> dict[str, Any]:
    if trigger_reason not in SUPPORTED_TRIGGER_REASONS:
        raise ValueError("TRIGGER_REASON_UNSUPPORTED")
    if not property_active:
        return {"status": ExecutionStatus.SKIPPED_INACTIVE_PROPERTY.value, "reason": "PROPERTY_INACTIVE"}
    if registry.is_paused(property_id_pseudo, model_family):
        return {"status": ExecutionStatus.SKIPPED_PAUSED.value, "reason": "RETRAINING_PAUSED"}
    if readiness.get("status") != "READY":
        return {"status": ExecutionStatus.SKIPPED_DATA_NOT_READY.value, "reason": readiness.get("reason") or "DATA_NOT_READY"}
    current = dict(existing or registry.status(property_id_pseudo, model_family))
    if current.get("lifecycle_status") == LifecycleState.TRAINING.value:
        return {"status": ExecutionStatus.SKIPPED_ALREADY_RUNNING.value, "reason": "TRAINING_ALREADY_RUNNING"}
    if trigger_reason == "NEW_DATA_THRESHOLD" and int(current.get("new_eligible_events", snapshot.get("row_count", 0)) or 0) < policy.minimum_new_eligible_events:
        return {"status": ExecutionStatus.SKIPPED_NO_MEANINGFUL_NEW_DATA.value, "reason": "NEW_DATA_THRESHOLD_NOT_MET"}
    if current.get("last_training_at"):
        try:
            last = datetime.fromisoformat(str(current["last_training_at"]).replace("Z", "+00:00"))
            if (datetime.now(timezone.utc) - last).total_seconds() < policy.minimum_time_since_training_hours * 3600:
                return {"status": ExecutionStatus.SKIPPED_COOLDOWN.value, "reason": "TRAINING_COOLDOWN_ACTIVE"}
        except (TypeError, ValueError):
            pass
    if snapshot.get("status") == "NOT_SELECTED" and (current.get("serving_version") or current.get("source_snapshot_checksum")):
        return {"status": ExecutionStatus.SKIPPED_NO_MEANINGFUL_NEW_DATA.value, "reason": "NO_NEW_IMMUTABLE_SNAPSHOT"}
    if current.get("source_snapshot_checksum") and current.get("source_snapshot_checksum") == snapshot.get("snapshot_checksum"):
        return {"status": ExecutionStatus.SKIPPED_NO_MEANINGFUL_NEW_DATA.value, "reason": "SNAPSHOT_UNCHANGED"}
    return {"status": ExecutionStatus.READY.value, "reason": None}


@task(name="evaluate-trigger", retries=0)
def evaluate_trigger(
    property_id_pseudo: str,
    model_family: str,
    trigger_reason: str,
    readiness: Any,
    snapshot: Any,
    *,
    registry_root: Any,
    policy: Any,
    existing: Any = None,
    property_active: bool = True,
) -> dict[str, Any]:
    """Expose the trigger gate as a first-class Prefect task."""
    registry = ModelRegistry(Path(registry_root))
    return _trigger_decision(
        registry=registry,
        property_id_pseudo=property_id_pseudo,
        model_family=model_family,
        trigger_reason=trigger_reason,
        readiness=readiness,
        snapshot=snapshot,
        policy=policy,
        existing=existing,
        property_active=property_active,
    )


@flow(name="casahost-per-property-retraining-v1")
def retraining_flow(
    *,
    property_id_pseudo: str,
    # Keep the Prefect-facing schema primitive; internal callers may still
    # pass enum values because `_normalize_family` handles both forms.
    model_family: str,
    trigger_reason: str,
    # The implementation keeps the rich Python contracts internally, while
    # Prefect receives JSON-compatible values and performs no lossy coercion.
    readiness_report: Any = None,
    snapshot_path: Any = None,
    snapshot_metadata_path: Any = None,
    feature_path: Any = None,
    feature_metadata_path: Any = None,
    rows: Any = None,
    registry_root: Any = Path("artifacts/lifecycle-registry"),
    policy: Any = None,
    existing: Any = None,
    baseline_metrics: Any = None,
    candidate_metrics: Any = None,
    tracking_uri: str | None = None,
    request_shadow: bool = False,
    dry_run: bool = False,
    test_only: bool = False,
    property_active: bool = True,
    # Prefect serializes flow parameters at decoration time; a callable
    # schema is not representable by Prefect/Pydantic.  Keep this test-only
    # hook runtime-flexible without changing its invocation semantics.
    trainer: Any | None = None,
) -> dict[str, Any]:
    """Run one bounded property/family orchestration execution."""
    started = perf_counter()
    family = _normalize_family(model_family); policy = policy or RetrainingPolicy(); registry = ModelRegistry(registry_root)

    def finish(payload: dict[str, Any]) -> dict[str, Any]:
        status = str(payload.get("status", "UNKNOWN"))
        RETRAINING_FLOW_RUNS.labels("SKIPPED" if status.startswith("SKIPPED") else status).inc()
        RETRAINING_DURATION.labels(family).observe(perf_counter() - started)
        if status.startswith("SKIPPED"):
            RETRAINING_SKIPPED.labels(status).inc()
        return payload
    readiness = evaluate_readiness(property_id_pseudo, family, readiness_report, policy=policy)
    snapshot = select_immutable_snapshot(property_id_pseudo, snapshot_path, snapshot_metadata_path)
    features = build_or_select_features(property_id_pseudo, feature_path, feature_metadata_path)
    run_id = logical_run_id(property_id_pseudo=property_id_pseudo, model_family=family, trigger_reason=trigger_reason,
                            snapshot_checksum=snapshot.get("snapshot_checksum"), feature_checksum=features.get("feature_checksum"),
                            policy_version=policy.policy_version)
    decision = evaluate_trigger(
        property_id_pseudo,
        family,
        trigger_reason,
        readiness,
        snapshot,
        registry_root=registry_root,
        policy=policy,
        existing=existing,
        property_active=property_active,
    )
    result: dict[str, Any] = {"contract_version": ORCHESTRATION_CONTRACT_VERSION, "run_id": run_id, "property_id_pseudo": property_id_pseudo, "model_family": family, "trigger_reason": trigger_reason, "readiness": readiness, "trigger": decision, "snapshot": snapshot, "features": features, "training_attempted": False, "candidate_version": None, "validation": None, "shadow_handoff": None, "automatic_active_promotion": False, "status": decision["status"], "dry_run": dry_run}
    if decision["status"] != ExecutionStatus.READY.value:
        return finish(result)
    if not dry_run:
        previous = registry.find_run(run_id)
        if previous is not None:
            replay = dict(previous)
            replay["idempotent_replay"] = True
            replay["training_attempted"] = False
            return finish(replay)
    candidate_version = registry.next_version(property_id_pseudo, family)
    if dry_run:
        result["planned_candidate_version"] = candidate_version
        result["status"] = ExecutionStatus.READY.value
        return finish(result)
    result["candidate_version"] = candidate_version
    try:
        with TrainingLock(registry_root, property_id_pseudo, family):
            result["training_attempted"] = True
            TRAINING_ATTEMPTS.labels(family, str(trigger_reason)).inc()
            registry.mark_training(property_id_pseudo, family, candidate_version, run_id)
            training = train_candidate(property_id_pseudo, family, candidate_version, snapshot=snapshot, features=features, readiness=readiness, trigger_reason=trigger_reason, training_policy=policy, rows=rows, test_only=test_only, trainer=trainer)
            result["training"] = training
            if training.get("status") != ExecutionStatus.TRAINED.value:
                registry.mark_training_failed(property_id_pseudo, family, candidate_version, training.get("reason", training.get("status", "TRAINING_FAILED")))
                result["status"] = training.get("status", ExecutionStatus.TRAINING_FAILED.value)
                TRAINING_FAILURES.labels(family, result["status"]).inc()
                return finish(result)
            TRAINING_SUCCESS.labels(family).inc()
            evaluation = evaluate_candidate(rows or [], candidate_metrics=candidate_metrics, baseline_metrics=baseline_metrics)
            result["validation"] = evaluation
            comparison = evaluation.get("baseline_comparison")
            lifecycle = LifecycleState.VALIDATED.value if evaluation.get("status") == "PASS" and comparison == "MODEL_BETTER" else LifecycleState.FAILED_VALIDATION.value
            candidate_dir = Path(registry_root) / "quarantine" / f"{property_id_pseudo}_{family}_{candidate_version}_{uuid.uuid4().hex}"
            candidate_dir.mkdir(parents=True, exist_ok=False)
            _atomic_json(candidate_dir / "candidate.json", {"test_only": test_only, "training": training, "validation": evaluation}, refuse_existing=True)
            metadata = {"property_id_pseudo": property_id_pseudo, "model_family": family, "candidate_version": candidate_version, "run_id": run_id, "lifecycle_status": lifecycle, "dataset_version": snapshot.get("dataset_version"), "source_snapshot_checksum": snapshot.get("snapshot_checksum"), "feature_version": features.get("feature_version"), "feature_artifact_checksum": features.get("feature_checksum"), "training_policy_version": policy.policy_version, "trigger_reason": trigger_reason, "random_seed": training.get("random_seed", 42), "evaluation_artifact": "candidate.json", "test_only": test_only}
            registration = register_candidate_task(registry, property_id_pseudo=property_id_pseudo, model_family=family, candidate_version=candidate_version, candidate_dir=candidate_dir, metadata=metadata)
            registry.validate_candidate(property_id_pseudo, family, candidate_version)
            CANDIDATES_REGISTERED.labels(family).inc()
            result["registry"] = registration
            lineage = log_mlflow_lifecycle(tracking_uri=tracking_uri or "file:mlruns", property_id_pseudo=property_id_pseudo, model_family=family, candidate_version=candidate_version, metadata={**metadata, "baseline_comparison": comparison})
            result["mlflow"] = lineage
            if lifecycle == LifecycleState.VALIDATED.value and request_shadow:
                result["shadow_handoff"] = request_shadow_assignment_task(registry, property_id_pseudo=property_id_pseudo, model_family=family, candidate_version=candidate_version, evidence={"evaluation": evaluation, "mlflow": lineage})
                SHADOW_HANDOFFS.labels(family).inc()
                result["status"] = ExecutionStatus.SHADOW.value
            else:
                result["status"] = ExecutionStatus.VALIDATED.value if lifecycle == LifecycleState.VALIDATED.value else ExecutionStatus.VALIDATION_FAILED.value
            if lifecycle != LifecycleState.VALIDATED.value:
                VALIDATION_FAILURES.labels(family).inc()
            registry.record_run(run_id, result)
            return finish(result)
    except RuntimeError as error:
        result["status"] = ExecutionStatus.INFRASTRUCTURE_FAILED.value if str(error) != "TRAINING_LOCK_BUSY" else ExecutionStatus.SKIPPED_ALREADY_RUNNING.value
        result["error_category"] = str(error)
        if str(error) == "TRAINING_LOCK_BUSY":
            RETRAINING_LOCK_CONTENTION.labels(family).inc()
        else:
            TRAINING_FAILURES.labels(family, result["status"]).inc()
        return finish(result)


def load_real_property_dry_run_reports(root: Path, property_id_pseudo: str) -> dict[str, Any]:
    """Load existing immutable R5/R6 reports without modifying them."""
    reports: dict[str, Any] = {}
    candidates = {
        ModelFamily.NEXT_ACTION_RANKER.value: root / "r5_3-real-model-report.json",
        ModelFamily.SCHEDULE_OPPORTUNITY_MODEL.value: root / "r6-real-model-report.json",
    }
    for family, path in candidates.items():
        if path.is_file():
            payload = _read_json(path)
            if payload.get("property_id_pseudo") in (None, property_id_pseudo):
                reports[family] = payload
    next_report = reports.get(ModelFamily.NEXT_ACTION_RANKER.value, {})
    reports.setdefault(ModelFamily.TIME_WINDOW_ESTIMATOR.value, {"TIME_WINDOW_MODEL_READINESS": next_report.get("TIME_WINDOW_MODEL_READINESS", {"status": "NOT_READY", "reason": "NO_REPORT"}), "time_estimator": next_report.get("time_estimator", {})})
    reports.setdefault(ModelFamily.ACTION_PARAMETER_ESTIMATOR.value, {"ACTION_PARAMETER_MODEL_READINESS": next_report.get("ACTION_PARAMETER_MODEL_READINESS", {"status": "NOT_READY", "reason": "NO_REPORT"})})
    reports.setdefault(ModelFamily.RECOMMENDATION_UTILITY_RANKER.value, {"RECOMMENDATION_FEEDBACK_MODEL_READINESS_V1": {"status": "NOT_READY", "reason": "NO_REAL_FEEDBACK_LABELS"}})
    return reports


def run_property_dry_run(*, property_id_pseudo: str, reports_root: Path = Path("artifacts"), registry_root: Path = Path("artifacts/lifecycle-registry")) -> dict[str, Any]:
    """Evaluate all families for the real property; no training or registry writes."""
    reports = load_real_property_dry_run_reports(reports_root, property_id_pseudo)
    results = {}
    for family in ModelFamily:
        report = reports.get(family.value, {})
        existing_lifecycle = report.get("lifecycle_status")
        existing_validation = None
        if family is ModelFamily.TIME_WINDOW_ESTIMATOR:
            existing_validation = "FAILED_VALIDATION" if report.get("TIME_WINDOW_MODEL_READINESS", {}).get("status") == "READY" and report.get("time_estimator", {}).get("baseline_comparison") == "BASELINE_BETTER" else None
        elif family is ModelFamily.NEXT_ACTION_RANKER:
            existing_lifecycle = existing_lifecycle or report.get("lifecycle_status")
            existing_validation = existing_lifecycle
        elif family is ModelFamily.SCHEDULE_OPPORTUNITY_MODEL:
            existing_validation = report.get("real_model") or "DATA_NOT_READY"
        result = retraining_flow(property_id_pseudo=property_id_pseudo, model_family=family.value, trigger_reason="SCHEDULED_INTERVAL", readiness_report=report, registry_root=registry_root, existing={"serving_version": "existing-serving-version", "source_snapshot_checksum": "unchanged-real-property-snapshot"}, dry_run=True)
        result["existing_model_lifecycle"] = existing_lifecycle
        result["existing_validation"] = existing_validation
        results[family.value] = result
    return {"property_id_pseudo": property_id_pseudo, "prefect_available": PREFECT_AVAILABLE, "training_started": False, "model_activation": False, "families": results, "registry_modified": False, "mqtt_device_execution": False, "operational_database_modified": False, "status": "DATA_COLLECTION_CONTINUES"}


@flow(name="casahost-per-property-readiness-scan-v1")
def readiness_scan(property_ids: Any, readiness_by_property_family: Any) -> list[dict[str, Any]]:
    """Periodic readiness-only scan; it never starts training."""
    output: list[dict[str, Any]] = []
    for property_id_pseudo in sorted({str(value) for value in property_ids}):
        family_reports = readiness_by_property_family.get(property_id_pseudo, {})
        for family in ModelFamily:
            output.append(evaluate_readiness(property_id_pseudo, family.value, family_reports.get(family.value, {})))
    return output


__all__ = [
    "ModelFamily", "LifecycleState", "ExecutionStatus", "RetrainingPolicy", "ModelRegistry", "TrainingLock",
    "PREFECT_AVAILABLE", "evaluate_readiness", "select_immutable_snapshot", "build_or_select_features",
    "chronological_validation", "train_candidate", "evaluate_candidate", "compare_baseline", "log_mlflow_lifecycle",
    "register_candidate_task", "request_shadow_assignment_task", "evaluate_trigger", "logical_run_id",
    "retraining_flow", "run_property_dry_run", "load_real_property_dry_run_reports",
    "readiness_scan",
]
