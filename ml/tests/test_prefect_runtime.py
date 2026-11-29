from __future__ import annotations

import os
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

os.environ.setdefault("PREFECT_HOME", str(Path("artifacts/prefect-home-tests").resolve()))

from prefect import flow, task

from casahost_ml.lifecycle import (
    ExecutionStatus,
    ModelFamily,
    PREFECT_AVAILABLE,
    TrainingLock,
    retraining_flow,
)


PROPERTY = "pro_765e60a22d9cf236aff0b77f"


def test_real_prefect_r12_dry_run_short_circuits_without_training(tmp_path: Path):
    assert PREFECT_AVAILABLE is True

    result = retraining_flow(
        property_id_pseudo=PROPERTY,
        model_family=ModelFamily.SCHEDULE_OPPORTUNITY_MODEL.value,
        trigger_reason="SCHEDULED_INTERVAL",
        readiness_report={"status": "NOT_READY", "reason": "NO_CANDIDATES"},
        registry_root=tmp_path / "registry",
        dry_run=True,
    )

    assert result["status"] == ExecutionStatus.SKIPPED_DATA_NOT_READY.value
    assert result["training_attempted"] is False
    assert result["automatic_active_promotion"] is False


def test_prefect_transient_retry_and_deterministic_skip():
    attempts = {"retry": 0, "skip": 0}

    @task(name="r12-test-transient-retry", retries=1, retry_delay_seconds=0)
    def transient_task() -> str:
        attempts["retry"] += 1
        if attempts["retry"] == 1:
            raise RuntimeError("TEST_ONLY_TRANSIENT_FAILURE")
        return "RECOVERED"

    @task(name="r12-test-data-not-ready", retries=1, retry_delay_seconds=0)
    def skip_task() -> str:
        attempts["skip"] += 1
        return ExecutionStatus.SKIPPED_DATA_NOT_READY.value

    @flow(name="r12-test-retry-and-skip")
    def test_flow() -> tuple[str, str]:
        return transient_task(), skip_task()

    assert test_flow() == ("RECOVERED", ExecutionStatus.SKIPPED_DATA_NOT_READY.value)
    assert attempts == {"retry": 2, "skip": 1}


def test_prefect_concurrency_lock_and_independent_keys(tmp_path: Path):
    root = tmp_path / "registry"
    started = threading.Event()
    release = threading.Event()

    @task(name="r12-test-hold-training-lock")
    def hold_lock() -> str:
        with TrainingLock(root, PROPERTY, ModelFamily.NEXT_ACTION_RANKER.value):
            started.set()
            assert release.wait(timeout=10)
            return "HELD"

    @flow(name="r12-test-lock-holder")
    def holder_flow() -> str:
        return hold_lock()

    @task(name="r12-test-contend-training-lock")
    def contend_lock() -> str:
        try:
            with TrainingLock(root, PROPERTY, ModelFamily.NEXT_ACTION_RANKER.value):
                return "ACQUIRED"
        except RuntimeError as error:
            return str(error)

    @flow(name="r12-test-lock-contender")
    def contender_flow() -> str:
        return contend_lock()

    with ThreadPoolExecutor(max_workers=1) as executor:
        held = executor.submit(holder_flow)
        assert started.wait(timeout=10)
        assert contender_flow() == "TRAINING_LOCK_BUSY"
        release.set()
        assert held.result(timeout=20) == "HELD"

    @task(name="r12-test-independent-lock-keys")
    def independent_keys() -> tuple[str, str]:
        with TrainingLock(root, "property-a", ModelFamily.NEXT_ACTION_RANKER.value):
            with TrainingLock(root, "property-b", ModelFamily.NEXT_ACTION_RANKER.value):
                return "A", "B"

    @flow(name="r12-test-independent-locks")
    def independent_flow() -> tuple[str, str]:
        return independent_keys()

    assert independent_flow() == ("A", "B")
