from __future__ import annotations

import argparse
import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Mapping

from casahost_ml.baseline.routine import BaselineConfig, detect_routines
from casahost_ml.config import DataSourceConfigurationError, PipelineConfig
from casahost_ml.evaluation.backtest import run_temporal_backtest
from casahost_ml.evaluation.owner_behavior_closure import evaluate_per_property
from casahost_ml.evaluation.readiness import assess_readiness
from casahost_ml.evaluation.m10_readiness import write_readiness_report
from casahost_ml.evaluation.sweep import development_sweep_configs, parameter_sweep
from casahost_ml.extraction.postgres import extract_schedule_events
from casahost_ml.extraction.postgres import ReadOnlyQueryError
from casahost_ml.extraction.owner_behavior_review import (
    review_summary_report,
    summarize_owner_behavior_groups,
)
from casahost_ml.extraction.owner_behavior_approval import (
    OwnerBehaviorApproval,
    build_owner_behavior_manifest,
    write_owner_behavior_manifest,
)
from casahost_ml.extraction.owner_behavior_sessions import (
    review_session_report,
    segment_owner_behavior_sessions,
)
from casahost_ml.extraction.owner_behavior_timing import (
    classify_timing_file,
    write_timing_classification,
)
from casahost_ml.extraction.owner_behavior_approval_pipeline import (
    ApprovedSnapshotError,
    audit_approved_legacy_scopes,
    audit_final_six_source_rows,
    build_review_scope_identity_map,
    extract_approved_events,
    hydrate_legacy_review_metadata,
    load_approved_manifest,
    write_approved_snapshot,
)
from casahost_ml.extraction.owner_behavior_incremental import (
    build_incremental_manifest,
    build_incremental_review_artifact,
    collect_reviewed_command_fingerprints,
    derive_incremental_boundary,
    discover_incremental_sessions,
    extract_incremental_approved_events,
    merge_snapshot_events,
    prepare_incremental_review,
    refresh_readiness,
    write_immutable_json,
    write_incremental_snapshot,
)
from casahost_ml.snapshots.parquet import (
    SnapshotSchemaError,
    arrow_schema_summary,
    build_event_arrow_table,
    cast_arrow_table_to_canonical,
    read_snapshot,
    read_snapshot_metadata,
    snapshot_arrow_schema,
    write_snapshot,
)
from casahost_ml.features.builders import (
    FeatureBuildError,
    build_and_write_next_action,
    build_and_write_schedule_opportunity,
)
from casahost_ml.features.contracts import FEATURE_SCHEMA_VERSION
from casahost_ml.models.pipeline import train_next_action_model
from casahost_ml.models.r5_1 import evaluate_r5_1_taxonomy
from casahost_ml.models.recommendation import RecommendationContractError, RecommendationReadinessConfig
from casahost_ml.models.recommendation_pipeline import train_schedule_opportunity_model
from casahost_ml.decision.offline import run_offline_dry_run
from casahost_ml.feedback import (
    assess_feedback_readiness,
    build_learning_features,
    extract_feedback_events,
    record_feedback_mlflow_lineage,
    write_feedback_snapshot,
    write_learning_features,
)
from casahost_ml.lifecycle import (
    ModelFamily,
    ModelRegistry,
    RetrainingPolicy,
    retraining_flow,
    run_property_dry_run,
)
from casahost_ml.observability import audit_metric_cardinality, monitoring_report
from casahost_ml.api.metrics import metric_label_names
from casahost_ml.generative.evaluation import run_fixture_evaluation
from casahost_ml.generative.evaluation_r15_3 import run_conversational_evaluation
from casahost_ml.generative.evaluation_r15_4 import run_explanation_evaluation
from casahost_ml.generative.evaluation_r15_5 import run_action_evaluation
from casahost_ml.generative.evaluation_r15_6 import evaluate_creation_cases
from casahost_ml.generative.evaluation_r15_7 import evaluate_workflow_cases
from casahost_ml.generative.evaluation_r15_8 import evaluate_semantic_cases
from casahost_ml.generative.evaluation_r15_9 import evaluate_authorization_cases
from casahost_ml.generative.evaluation_r15_10 import write_quality_artifacts

_MODES = ["PRODUCTION", "CONTROLLED_VALIDATION", "CONTROLLED_VALIDATION_LEGACY", "OWNER_BEHAVIOR_VALIDATION"]


def _json(value: object) -> None:
    print(json.dumps(value, indent=2, sort_keys=True, default=str))


def _checksum_path(path: Path) -> str | None:
    if not path.exists():
        return None
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _load_approved_review_payload(classification_path: Path, parent_manifest_path: Path) -> dict:
    """Load the frozen classification plus its omitted legacy review fields."""
    raw = json.loads(classification_path.read_text(encoding="utf-8"))
    legacy_identity = build_review_scope_identity_map(raw, parent_manifest_path)
    hydrated = hydrate_legacy_review_metadata(raw, classification_path)
    # Preserve the C.4 fingerprints derived from the original immutable
    # projection.  Hydrating action/timezone metadata must not create new
    # identities or alter Owner decisions.
    for session in hydrated.get("subgroups", []):
        if isinstance(session, dict):
            subgroup_id = str(session.get("subgroup_id"))
            identity = legacy_identity.get(subgroup_id)
            if identity and not session.get("review_scope_fingerprint"):
                session["review_scope_fingerprint"] = identity["review_scope_fingerprint"]
    return hydrated


def _load_feature_source(snapshot: Path, metadata_path: Path, property_id_pseudo: str) -> tuple[list, dict]:
    """Load and validate one frozen event snapshot without touching PostgreSQL."""
    metadata = read_snapshot_metadata(metadata_path)
    if metadata.get("schema_version") != "schedule_opportunity_events_schema_v1":
        raise FeatureBuildError("SOURCE_SCHEMA_VERSION_MISMATCH")
    if metadata.get("row_count") is not None and int(metadata["row_count"]) < 0:
        raise FeatureBuildError("SOURCE_METADATA_INVALID")
    events = read_snapshot(snapshot)
    if metadata.get("row_count") is not None and int(metadata["row_count"]) != len(events):
        raise FeatureBuildError("SOURCE_ROW_COUNT_MISMATCH")
    if any(event.property_id_pseudo != property_id_pseudo for event in events):
        raise FeatureBuildError("PROPERTY_ISOLATION_VIOLATION")
    expected_content = hashlib.sha256(json.dumps(
        [event.model_dump(mode="python") for event in sorted(
            events, key=lambda event: (
                event.local_datetime, event.property_id_pseudo, event.device_id_pseudo,
                event.capability, event.normalized_action, event.dataset_event_id,
            )
        )], sort_keys=True, separators=(",", ":"), default=str,
    ).encode("utf-8")).hexdigest()
    declared_content = metadata.get("content_sha256")
    if declared_content and declared_content != expected_content:
        raise FeatureBuildError("SOURCE_SNAPSHOT_CHECKSUM_MISMATCH")
    return events, metadata


def _baseline_config_for_source(metadata: dict) -> BaselineConfig:
    mode = str(metadata.get("validation_mode", "PRODUCTION"))
    if mode not in _MODES:
        raise FeatureBuildError("SOURCE_VALIDATION_MODE_INVALID")
    environment = "PRODUCTION" if mode == "PRODUCTION" else "DEVELOPMENT"
    return BaselineConfig(validation_mode=mode, allowed_data_environments=(environment,))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="casahost-ml")
    sub = parser.add_subparsers(dest="command", required=True)
    extract = sub.add_parser("extract", help="read PostgreSQL and write a Parquet snapshot")
    extract.add_argument("--output-dir", type=Path)
    extract.add_argument("--mode", choices=_MODES)
    extract.add_argument("--source-label")
    extract.add_argument("--legacy-manifest", type=Path)
    extract.add_argument("--owner-behavior-manifest", type=Path)
    profile = sub.add_parser("profile", help="read-only profile of eligible source rows")
    profile.add_argument("--output-dir", type=Path)
    profile.add_argument("--mode", choices=_MODES)
    profile.add_argument("--source-label")
    profile.add_argument("--legacy-manifest", type=Path)
    profile.add_argument("--owner-behavior-manifest", type=Path)
    baseline = sub.add_parser("baseline", help="run deterministic routine detector")
    baseline.add_argument("--input", type=Path, required=True)
    baseline.add_argument("--output-json", type=Path)
    baseline.add_argument("--mode", choices=_MODES)
    backtest = sub.add_parser("backtest", help="run chronological persistence check")
    backtest.add_argument("--input", type=Path, required=True)
    backtest.add_argument("--holdout-days", type=int, default=7)
    backtest.add_argument("--mode", choices=_MODES)
    readiness = sub.add_parser("readiness", help="assess the configurable ML readiness gate")
    readiness.add_argument("--input", type=Path, required=True)
    readiness.add_argument("--mode", choices=_MODES)
    readiness.add_argument("--output-json", type=Path)
    feedback_snapshot = sub.add_parser(
        "feedback-snapshot",
        help="read-only R11 feedback snapshot, learning contract, and readiness report",
    )
    feedback_snapshot.add_argument(
        "--output", type=Path,
        default=Path("snapshots/recommendation_feedback_validation_v1.parquet"),
    )
    feedback_snapshot.add_argument("--metadata", type=Path)
    feedback_snapshot.add_argument(
        "--features", type=Path,
        default=Path("snapshots/recommendation_ranking_features_v1.parquet"),
    )
    feedback_snapshot.add_argument("--feature-metadata", type=Path)
    feedback_snapshot.add_argument("--readiness", type=Path)
    feedback_snapshot.add_argument(
        "--validation-mode", choices=("PRODUCTION", "CONTROLLED_VALIDATION"),
        default="PRODUCTION",
    )
    feedback_snapshot.add_argument("--tracking-uri")
    lifecycle = sub.add_parser(
        "orchestrate-retraining",
        help="run one bounded property/model-family lifecycle orchestration",
    )
    lifecycle.add_argument("--property", dest="property_id_pseudo", required=True)
    lifecycle.add_argument("--model-family", choices=[family.value for family in ModelFamily], required=True)
    lifecycle.add_argument("--trigger", default="MANUAL_ADMIN_TRIGGER")
    lifecycle.add_argument("--readiness", type=Path)
    lifecycle.add_argument("--snapshot", type=Path)
    lifecycle.add_argument("--snapshot-metadata", type=Path)
    lifecycle.add_argument("--features", type=Path)
    lifecycle.add_argument("--feature-metadata", type=Path)
    lifecycle.add_argument("--rows-json", type=Path)
    lifecycle.add_argument("--registry-root", type=Path, default=Path("artifacts/lifecycle-registry"))
    lifecycle.add_argument("--tracking-uri")
    lifecycle.add_argument("--report", type=Path)
    lifecycle.add_argument("--request-shadow", action="store_true")
    lifecycle.add_argument("--dry-run", action="store_true")
    lifecycle.add_argument("--test-only", action="store_true")
    r12_dry_run = sub.add_parser(
        "r12-property-dry-run",
        help="evaluate all R12 model families for one real property without training",
    )
    r12_dry_run.add_argument("--property", dest="property_id_pseudo", default="pro_765e60a22d9cf236aff0b77f")
    r12_dry_run.add_argument("--reports-root", type=Path, default=Path("artifacts"))
    r12_dry_run.add_argument("--registry-root", type=Path, default=Path("artifacts/lifecycle-registry"))
    r12_dry_run.add_argument("--output-json", type=Path)
    observability = sub.add_parser(
        "observability-report",
        help="read-only operator monitoring report for one property and metric-cardinality audit",
    )
    observability.add_argument("--property", dest="property_id_pseudo", default="pro_765e60a22d9cf236aff0b77f")
    observability.add_argument("--reports-root", type=Path, default=Path("artifacts"))
    observability.add_argument("--output-json", type=Path)
    m10_readiness = sub.add_parser(
        "m10-readiness",
        help="build a read-only recommendation/prediction data-readiness report",
    )
    m10_readiness.add_argument("--artifacts-root", type=Path, default=Path("ml/artifacts"))
    m10_readiness.add_argument("--snapshots-root", type=Path, default=Path("ml/snapshots"))
    m10_readiness.add_argument("--registry-root", type=Path)
    m10_readiness.add_argument(
        "--output-json", type=Path,
        default=Path("ml/evaluation/m10_recommendation_data_readiness.json"),
    )
    generative_evaluate = sub.add_parser(
        "generative-evaluate",
        help="run the deterministic R15.1 multilingual/intent contract fixture",
    )
    generative_evaluate.add_argument(
        "--output-json", type=Path,
        default=Path("artifacts/generative/r15_1_evaluation.json"),
    )
    generative_conversation_evaluate = sub.add_parser(
        "generative-conversation-evaluate",
        help="run the deterministic R15.3 read-only conversational fixture",
    )
    generative_conversation_evaluate.add_argument(
        "--output-json", type=Path,
        default=Path("artifacts/generative/r15_3_conversation_evaluation.json"),
    )
    generative_explanation_evaluate = sub.add_parser(
        "generative-explanation-evaluate",
        help="run the deterministic R15.4 grounded explanation fixture",
    )
    generative_explanation_evaluate.add_argument(
        "--output-json", type=Path,
        default=Path("artifacts/generative/r15_4_explanation_evaluation.json"),
    )
    generative_action_evaluate = sub.add_parser(
        "generative-action-evaluate",
        help="run the TEST_ONLY R15.5 natural-language device action corpus",
    )
    generative_action_evaluate.add_argument(
        "--output-json", type=Path,
        default=Path("artifacts/generative/r15_5_action_evaluation.json"),
    )
    generative_creation_evaluate = sub.add_parser(
        "generative-creation-evaluate",
        help="run the TEST_ONLY R15.6 schedule/scene creation corpus",
    )
    generative_creation_evaluate.add_argument(
        "--output-json", type=Path,
        default=Path("artifacts/generative/r15_6_creation_evaluation.json"),
    )
    generative_workflow_evaluate = sub.add_parser(
        "generative-workflow-evaluate",
        help="run the TEST_ONLY R15.7 bounded workflow corpus",
    )
    generative_workflow_evaluate.add_argument(
        "--output-json", type=Path,
        default=Path("artifacts/generative/r15_7_workflow_evaluation.json"),
    )
    generative_semantic_evaluate = sub.add_parser(
        "generative-semantic-evaluate",
        help="run the TEST_ONLY R15.8 context and semantic resolution corpus",
    )
    generative_semantic_evaluate.add_argument(
        "--output-json", type=Path,
        default=Path("artifacts/generative/r15_8_semantic_evaluation.json"),
    )
    generative_authorization_evaluate = sub.add_parser(
        "generative-authorization-evaluate",
        help="run the TEST_ONLY R15.9 identity and authorization matrix",
    )
    generative_authorization_evaluate.add_argument(
        "--output-json", type=Path,
        default=Path("artifacts/generative/r15_9_authorization_evaluation.json"),
    )
    r15_10_evaluate = sub.add_parser(
        "r15-10-evaluate", aliases=["generative-quality-evaluate"],
        help="run the consolidated deterministic R15.10 quality and safety suite",
    )
    r15_10_evaluate.add_argument(
        "--output-json", type=Path,
        default=Path("artifacts/generative/r15_10_quality_evaluation.json"),
    )
    r15_10_evaluate.add_argument(
        "--report", type=Path,
        default=Path("docs/m10/M10-R15.10-GENERATIVE-QUALITY-REPORT.md"),
    )
    lifecycle_status = sub.add_parser("lifecycle-status", help="inspect one property/model-family lifecycle state")
    lifecycle_status.add_argument("--property", dest="property_id_pseudo", required=True)
    lifecycle_status.add_argument("--model-family", choices=[family.value for family in ModelFamily], required=True)
    lifecycle_status.add_argument("--registry-root", type=Path, default=Path("artifacts/lifecycle-registry"))
    lifecycle_pause = sub.add_parser("pause-retraining", help="pause one property/model-family retraining key")
    lifecycle_pause.add_argument("--property", dest="property_id_pseudo", required=True)
    lifecycle_pause.add_argument("--model-family", choices=[family.value for family in ModelFamily], required=True)
    lifecycle_pause.add_argument("--registry-root", type=Path, default=Path("artifacts/lifecycle-registry"))
    lifecycle_resume = sub.add_parser("resume-retraining", help="resume one property/model-family retraining key")
    lifecycle_resume.add_argument("--property", dest="property_id_pseudo", required=True)
    lifecycle_resume.add_argument("--model-family", choices=[family.value for family in ModelFamily], required=True)
    lifecycle_resume.add_argument("--registry-root", type=Path, default=Path("artifacts/lifecycle-registry"))
    next_features = sub.add_parser(
        "build-next-action-features",
        help="build an immutable, property-scoped next-action feature artifact",
    )
    next_features.add_argument("--snapshot", type=Path, required=True)
    next_features.add_argument("--snapshot-metadata", type=Path, required=True)
    next_features.add_argument("--property", dest="property_id_pseudo", required=True)
    next_features.add_argument("--output", type=Path, required=True)
    schedule_features = sub.add_parser(
        "build-schedule-opportunity-features",
        help="build an immutable, property-scoped schedule-opportunity feature artifact",
    )
    schedule_features.add_argument("--snapshot", type=Path, required=True)
    schedule_features.add_argument("--snapshot-metadata", type=Path, required=True)
    schedule_features.add_argument("--property", dest="property_id_pseudo", required=True)
    schedule_features.add_argument("--output", type=Path, required=True)
    schedule_features.add_argument("--readiness", type=Path)
    train_next_action = sub.add_parser(
        "train-next-action-model",
        help="evaluate readiness and train a per-property next-action model when eligible",
    )
    train_next_action.add_argument("--features", type=Path, required=True)
    train_next_action.add_argument("--feature-metadata", type=Path)
    train_next_action.add_argument("--property", dest="property_id_pseudo", required=True)
    train_next_action.add_argument("--model-root", type=Path, default=Path("models"))
    train_next_action.add_argument("--report", type=Path)
    train_next_action.add_argument("--tracking-uri")
    train_schedule = sub.add_parser(
        "train-schedule-opportunity-model",
        help="evaluate readiness and train the per-property Schedule Opportunity model when eligible",
    )
    train_schedule.add_argument("--features", type=Path, required=True)
    train_schedule.add_argument("--feature-metadata", type=Path)
    train_schedule.add_argument("--property", dest="property_id_pseudo", required=True)
    train_schedule.add_argument("--model-root", type=Path, default=Path("models"))
    train_schedule.add_argument("--report", type=Path)
    train_schedule.add_argument("--tracking-uri")
    dry_run = sub.add_parser(
        "decision-dry-run",
        help="evaluate current local R5/R6 artifacts through the offline R7 decision policy",
    )
    dry_run.add_argument("--property", dest="property_id_pseudo", required=True)
    dry_run.add_argument("--next-action-features", type=Path, required=True)
    dry_run.add_argument("--next-action-model-root", type=Path, required=True)
    dry_run.add_argument("--schedule-features", type=Path, required=True)
    dry_run.add_argument("--schedule-metadata", type=Path)
    dry_run.add_argument("--output-json", type=Path)
    taxonomy = sub.add_parser(
        "evaluate-next-action-taxonomy",
        help="evaluate the immutable R4 artifact with the R5.1 hierarchical target taxonomy",
    )
    taxonomy.add_argument("--features", type=Path, required=True)
    taxonomy.add_argument("--feature-metadata", type=Path)
    taxonomy.add_argument("--property", dest="property_id_pseudo", required=True)
    taxonomy.add_argument("--report", type=Path)
    sweep = sub.add_parser("sweep", help="run descriptive baseline threshold sensitivity")
    sweep.add_argument("--input", type=Path, required=True)
    sweep.add_argument("--mode", choices=_MODES)
    review_groups = sub.add_parser(
        "review-groups",
        help="read-only, privacy-safe historical Owner-behavior review groups",
    )
    review_groups.add_argument("--limit", type=int, default=4)
    review_groups.add_argument("--output-json", type=Path)
    prepare_manifest = sub.add_parser(
        "prepare-owner-manifest",
        help="write a pending manifest containing generated groups as ambiguous",
    )
    prepare_manifest.add_argument("--output", type=Path, required=True)
    prepare_manifest.add_argument("--limit", type=int, default=4)
    prepare_manifest.add_argument("--source-schema-version", default=None)
    session_review = sub.add_parser(
        "review-sessions",
        help="read-only, bounded local-time Owner-behavior session review",
    )
    session_review.add_argument("--parent-groups", type=int, default=4)
    session_review.add_argument("--max-sessions", type=int, default=None)
    session_review.add_argument("--output-json", type=Path)
    timing = sub.add_parser(
        "classify-timing",
        help="apply the Owner-attested timing rule to a session-review artifact",
    )
    timing.add_argument(
        "--input", type=Path,
        default=Path("discovery/owner_behavior_session_review.v1.json"),
    )
    timing.add_argument(
        "--output-json", type=Path,
        default=Path("discovery/owner_behavior_timing_classification.v1.json"),
    )
    approve = sub.add_parser(
        "approve-owner-behavior",
        help="create the Owner-attested offline manifest and approved snapshot",
    )
    approve.add_argument(
        "--classification", type=Path,
        default=Path("discovery/owner_behavior_timing_classification.v1.json"),
    )
    approve.add_argument(
        "--manifest", type=Path,
        default=Path("discovery/owner_behavior_approved_manifest.v1.json"),
    )
    approve.add_argument(
        "--parent-manifest", type=Path,
        default=Path("discovery/owner_behavior_validation_manifest.v2.json"),
    )
    approve.add_argument(
        "--snapshot", type=Path,
        default=Path("snapshots/owner_behavior_validation_v1.parquet"),
    )
    approve.add_argument(
        "--snapshot-metadata", type=Path,
        default=Path("snapshots/owner_behavior_validation_v1.metadata.json"),
    )
    audit_approved = sub.add_parser(
        "audit-approved-owner-behavior",
        help="read-only batch audit of every approved legacy review scope",
    )
    audit_approved.add_argument(
        "--classification", type=Path,
        default=Path("discovery/owner_behavior_timing_classification.v1.json"),
    )
    audit_approved.add_argument(
        "--manifest", type=Path,
        default=Path("discovery/owner_behavior_approved_manifest.v1.json"),
    )
    audit_approved.add_argument(
        "--parent-manifest", type=Path,
        default=Path("discovery/owner_behavior_validation_manifest.v2.json"),
    )
    audit_approved.add_argument(
        "--output-json", type=Path,
        default=Path("discovery/owner_behavior_approved_scope_audit.v1.json"),
    )
    audit_approved.add_argument("--diagnostic-window-seconds", type=float, default=2.0)
    source_audit = sub.add_parser(
        "audit-final-six-source-rows",
        help="read-only broad source-row existence audit for unresolved legacy scopes",
    )
    source_audit.add_argument(
        "--classification", type=Path,
        default=Path("discovery/owner_behavior_timing_classification.v1.json"),
    )
    source_audit.add_argument(
        "--manifest", type=Path,
        default=Path("discovery/owner_behavior_approved_manifest.v1.json"),
    )
    source_audit.add_argument(
        "--parent-manifest", type=Path,
        default=Path("discovery/owner_behavior_validation_manifest.v2.json"),
    )
    source_audit.add_argument(
        "--output-json", type=Path,
        default=Path("discovery/owner_behavior_final_six_source_audit.v1.json"),
    )
    incremental_candidates = sub.add_parser(
        "refresh-owner-behavior-candidates",
        help="discover only new Owner-behavior sessions after the frozen boundary",
    )
    incremental_candidates.add_argument("--previous-snapshot-metadata", type=Path,
        default=Path("snapshots/owner_behavior_validation_v1.metadata.json"))
    incremental_candidates.add_argument("--previous-artifact", type=Path, action="append", default=[])
    incremental_candidates.add_argument("--output-json", type=Path,
        default=Path("discovery/owner_behavior_incremental_candidates.v2.json"))
    incremental_candidates.add_argument("--overlap-seconds", type=int, default=0)
    incremental_candidates.add_argument("--parent-groups", type=int, default=4)
    incremental_candidates.add_argument("--max-sessions", type=int, default=None)
    incremental_candidates.add_argument("--version", type=int, default=2)
    incremental_review = sub.add_parser(
        "prepare-owner-behavior-review",
        help="prepare an incremental candidate artifact for explicit Owner decisions",
    )
    incremental_review.add_argument("--input", type=Path, required=True)
    incremental_review.add_argument("--output-json", type=Path, required=True)
    incremental_review.add_argument("--version", type=int, default=None)
    incremental_approve = sub.add_parser(
        "approve-owner-behavior-review",
        help="apply explicit APPROVE/REJECT/EXCLUDE decisions to an incremental review",
    )
    incremental_approve.add_argument("--review", type=Path, required=True)
    incremental_approve.add_argument("--decisions", type=Path, required=True)
    incremental_approve.add_argument("--previous-manifest", type=Path,
        default=Path("discovery/owner_behavior_approved_manifest.v1.json"))
    incremental_approve.add_argument("--output", type=Path,
        default=Path("discovery/owner_behavior_approved_manifest.v2.json"))
    incremental_approve.add_argument("--version", type=int, default=2)
    incremental_refresh = sub.add_parser(
        "refresh-owner-behavior-readiness",
        help="build the next immutable snapshot and recompute per-property readiness",
    )
    incremental_refresh.add_argument("--manifest", type=Path, required=True)
    incremental_refresh.add_argument("--previous-snapshot", type=Path,
        default=Path("snapshots/owner_behavior_validation_v1.parquet"))
    incremental_refresh.add_argument("--previous-snapshot-metadata", type=Path,
        default=Path("snapshots/owner_behavior_validation_v1.metadata.json"))
    incremental_refresh.add_argument("--snapshot", type=Path,
        default=Path("snapshots/owner_behavior_validation_v2.parquet"))
    incremental_refresh.add_argument("--snapshot-metadata", type=Path,
        default=Path("snapshots/owner_behavior_validation_v2.metadata.json"))
    incremental_refresh.add_argument("--output-json", type=Path,
        default=Path("discovery/owner_behavior_readiness_v2.json"))
    args = parser.parse_args(argv)

    if args.command == "generative-evaluate":
        payload = run_fixture_evaluation()
        args.output_json.parent.mkdir(parents=True, exist_ok=True)
        args.output_json.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        _json(payload)
        return 0
    if args.command == "generative-conversation-evaluate":
        payload = run_conversational_evaluation()
        args.output_json.parent.mkdir(parents=True, exist_ok=True)
        args.output_json.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        _json(payload)
        return 0
    if args.command == "generative-explanation-evaluate":
        payload = run_explanation_evaluation()
        args.output_json.parent.mkdir(parents=True, exist_ok=True)
        args.output_json.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        _json(payload)
        return 0
    if args.command == "generative-action-evaluate":
        payload = run_action_evaluation()
        args.output_json.parent.mkdir(parents=True, exist_ok=True)
        args.output_json.write_text(json.dumps(payload, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
        _json(payload)
        return 0
    if args.command == "generative-creation-evaluate":
        payload = evaluate_creation_cases()
        args.output_json.parent.mkdir(parents=True, exist_ok=True)
        args.output_json.write_text(json.dumps(payload, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
        _json(payload)
        return 0
    if args.command == "generative-workflow-evaluate":
        payload = evaluate_workflow_cases()
        args.output_json.parent.mkdir(parents=True, exist_ok=True)
        args.output_json.write_text(json.dumps(payload, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
        _json(payload)
        return 0
    if args.command == "generative-semantic-evaluate":
        payload = evaluate_semantic_cases()
        args.output_json.parent.mkdir(parents=True, exist_ok=True)
        args.output_json.write_text(json.dumps(payload, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
        _json(payload)
        return 0
    if args.command == "generative-authorization-evaluate":
        payload = evaluate_authorization_cases()
        args.output_json.parent.mkdir(parents=True, exist_ok=True)
        args.output_json.write_text(json.dumps(payload, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
        _json(payload)
        return 0
    if args.command in {"r15-10-evaluate", "generative-quality-evaluate"}:
        payload, artifact_path, report_path = write_quality_artifacts(
            artifact_path=args.output_json,
            report_path=args.report,
        )
        _json({
            "artifact": str(artifact_path),
            "report": str(report_path),
            "total_evaluation_cases": payload.get("total_evaluation_cases", 0),
            "release_gates": payload.get("release_gates", {}),
            "hosted_provider": payload.get("provider", {}).get("status"),
        })
        return 0 if payload.get("release_gates", {}).get("overall") == "PASS" else 1

    if args.command == "feedback-snapshot":
        metadata_path = args.metadata or args.output.with_suffix(".metadata.json")
        feature_metadata_path = args.feature_metadata or args.features.with_suffix(".metadata.json")
        try:
            config = PipelineConfig.from_environment()
            extraction = extract_feedback_events(config, validation_mode=args.validation_mode)
            snapshot = write_feedback_snapshot(
                extraction.events, args.output, metadata_path, extraction.report,
            )
            examples = build_learning_features(extraction.events)
            feature_snapshot = write_learning_features(examples, args.features, feature_metadata_path)
            readiness_payload = assess_feedback_readiness(extraction.events, extraction.report)
            if args.readiness:
                args.readiness.parent.mkdir(parents=True, exist_ok=True)
                args.readiness.write_text(
                    json.dumps(readiness_payload, indent=2, sort_keys=True) + "\n",
                    encoding="utf-8",
                )
            lineage = record_feedback_mlflow_lineage(
                tracking_uri=args.tracking_uri or os.getenv("CASAHOST_ML_MLFLOW_TRACKING_URI"),
                readiness=readiness_payload,
                metadata_path=metadata_path,
                property_ids=sorted({event.property_id_pseudo for event in extraction.events}),
            )
            payload = {
                "snapshot": snapshot,
                "feature_snapshot": feature_snapshot,
                "readiness": readiness_payload,
                "mlflow_lineage": lineage,
                "model_created": False,
                "model_activated": False,
                "operational_database_modified": False,
                "mqtt_or_device_execution": False,
            }
            _json(payload)
            return 0
        except Exception as error:  # pragma: no cover - datasource dependent
            safe_category = error.code if isinstance(error, DataSourceConfigurationError) else type(error).__name__
            payload = {
                "runtime_status": "FEEDBACK_SNAPSHOT_NOT_OBSERVED",
                "runtime_error_category": safe_category,
                "model_created": False,
                "model_activated": False,
                "operational_database_modified": False,
                "mqtt_or_device_execution": False,
            }
            if isinstance(error, DataSourceConfigurationError):
                payload["configuration_error"] = str(error)
            _json(payload)
            return 2

    if args.command == "orchestrate-retraining":
        try:
            readiness = json.loads(args.readiness.read_text(encoding="utf-8")) if args.readiness else {}
            rows = json.loads(args.rows_json.read_text(encoding="utf-8")) if args.rows_json else []
            if not isinstance(rows, list):
                raise ValueError("ROWS_JSON_MUST_BE_ARRAY")
            result = retraining_flow(
                property_id_pseudo=args.property_id_pseudo,
                model_family=args.model_family,
                trigger_reason=args.trigger,
                readiness_report=readiness,
                snapshot_path=args.snapshot,
                snapshot_metadata_path=args.snapshot_metadata,
                feature_path=args.features,
                feature_metadata_path=args.feature_metadata,
                rows=rows,
                registry_root=args.registry_root,
                policy=RetrainingPolicy(),
                tracking_uri=args.tracking_uri or os.getenv("CASAHOST_ML_MLFLOW_TRACKING_URI"),
                request_shadow=args.request_shadow,
                dry_run=args.dry_run,
                test_only=args.test_only,
            )
            if args.report:
                args.report.parent.mkdir(parents=True, exist_ok=True)
                args.report.write_text(json.dumps(result, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
            _json(result)
            return 0
        except Exception as error:
            _json({
                "runtime_status": "RETRAINING_ORCHESTRATION_NOT_OBSERVED",
                "runtime_error_category": getattr(error, "code", type(error).__name__),
                "training_started": False,
                "automatic_active_promotion": False,
                "operational_database_modified": False,
                "mqtt_device_execution": False,
            })
            return 2

    if args.command == "r12-property-dry-run":
        try:
            result = run_property_dry_run(
                property_id_pseudo=args.property_id_pseudo,
                reports_root=args.reports_root,
                registry_root=args.registry_root,
            )
            if args.output_json:
                args.output_json.parent.mkdir(parents=True, exist_ok=True)
                args.output_json.write_text(json.dumps(result, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
            _json(result)
            return 0
        except Exception as error:
            _json({
                "runtime_status": "R12_DRY_RUN_NOT_OBSERVED",
                "runtime_error_category": getattr(error, "code", type(error).__name__),
                "training_started": False,
                "automatic_active_promotion": False,
                "operational_database_modified": False,
                "mqtt_device_execution": False,
            })
            return 2

    if args.command == "observability-report":
        result = monitoring_report(args.reports_root, args.property_id_pseudo)
        result["metric_cardinality"] = audit_metric_cardinality(metric_label_names())
        result["monitoring_contract_version"] = "production_ml_observability_v1"
        if args.output_json:
            args.output_json.parent.mkdir(parents=True, exist_ok=True)
            args.output_json.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        _json(result)
        return 0

    if args.command == "m10-readiness":
        payload = write_readiness_report(
            args.output_json,
            artifacts_root=args.artifacts_root,
            snapshots_root=args.snapshots_root,
            registry_root=args.registry_root,
        )
        _json(payload)
        return 0

    if args.command == "lifecycle-status":
        _json(ModelRegistry(args.registry_root).status(args.property_id_pseudo, args.model_family))
        return 0

    if args.command in {"pause-retraining", "resume-retraining"}:
        paused = args.command == "pause-retraining"
        _json(ModelRegistry(args.registry_root).set_paused(args.property_id_pseudo, args.model_family, paused))
        return 0

    if args.command in {"build-next-action-features", "build-schedule-opportunity-features"}:
        try:
            events, source_metadata = _load_feature_source(
                args.snapshot, args.snapshot_metadata, args.property_id_pseudo,
            )
            if args.command == "build-next-action-features":
                manifest, diagnostics = build_and_write_next_action(
                    events,
                    property_id_pseudo=args.property_id_pseudo,
                    output=args.output,
                    source_snapshot=args.snapshot,
                    source_metadata=source_metadata,
                )
                result = {
                    "feature_family": "NEXT_ACTION",
                    "artifact": str(args.output),
                    "metadata": str(args.output.with_suffix(".metadata.json")),
                    "manifest": manifest.model_dump(mode="json"),
                    "diagnostics": diagnostics,
                    "NEXT_ACTION_FEATURE_READINESS": "DIAGNOSTIC_ONLY_R4",
                    "model_training": False,
                }
            else:
                manifest, diagnostics = build_and_write_schedule_opportunity(
                    events,
                    property_id_pseudo=args.property_id_pseudo,
                    output=args.output,
                    source_snapshot=args.snapshot,
                    source_metadata=source_metadata,
                    config=_baseline_config_for_source(source_metadata),
                )
                result = {
                    "feature_family": "SCHEDULE_OPPORTUNITY",
                    "artifact": str(args.output),
                    "metadata": str(args.output.with_suffix(".metadata.json")),
                    "manifest": manifest.model_dump(mode="json"),
                    "diagnostics": diagnostics,
                    "SCHEDULE_RECOMMENDATION_MODEL_READINESS": "DIAGNOSTIC_ONLY_R4",
                    "model_training": False,
                }
                if args.readiness:
                    readiness_payload = json.loads(args.readiness.read_text(encoding="utf-8"))
                    result["schedule_readiness_source"] = {
                        "status": readiness_payload.get("status"),
                        "PER_PROPERTY_MODEL_READINESS": readiness_payload.get("PER_PROPERTY_MODEL_READINESS"),
                    }
            _json(result)
            return 0
        except (FeatureBuildError, SnapshotSchemaError, ValueError, OSError) as error:
            _json({
                "runtime_status": "FEATURE_BUILD_NOT_OBSERVED",
                "runtime_error_category": getattr(error, "code", type(error).__name__),
                "operational_database_modified": False,
                "model_training": False,
            })
            return 2

    if args.command == "train-next-action-model":
        try:
            result = train_next_action_model(
                args.features,
                property_id_pseudo=args.property_id_pseudo,
                model_root=args.model_root,
                metadata_path=args.feature_metadata,
                tracking_uri=args.tracking_uri,
                report_path=args.report,
            )
            _json(result)
            return 0
        except Exception as error:
            _json({
                "runtime_status": "MODEL_TRAINING_NOT_OBSERVED",
                "runtime_error_category": getattr(error, "code", type(error).__name__),
                "model_created": False,
                "operational_database_modified": False,
                "mqtt_device_execution": False,
            })
            return 2

    if args.command == "train-schedule-opportunity-model":
        try:
            result = train_schedule_opportunity_model(
                args.features,
                property_id_pseudo=args.property_id_pseudo,
                model_root=args.model_root,
                metadata_path=args.feature_metadata,
                tracking_uri=args.tracking_uri,
                report_path=args.report,
            )
            _json(result)
            return 0
        except Exception as error:
            _json({
                "runtime_status": "RECOMMENDATION_MODEL_TRAINING_NOT_OBSERVED",
                "runtime_error_category": getattr(error, "code", type(error).__name__),
                "model_created": False,
                "operational_database_modified": False,
                "mqtt_device_execution": False,
            })
            return 2

    if args.command == "decision-dry-run":
        try:
            result = run_offline_dry_run(
                property_id_pseudo=args.property_id_pseudo,
                next_action_features=args.next_action_features,
                next_action_model_root=args.next_action_model_root,
                schedule_features=args.schedule_features,
                schedule_metadata=args.schedule_metadata,
            )
            if args.output_json:
                args.output_json.parent.mkdir(parents=True, exist_ok=True)
                args.output_json.write_text(json.dumps(result, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8")
            _json(result)
            return 0
        except Exception as error:
            _json({
                "runtime_status": "DECISION_DRY_RUN_NOT_OBSERVED",
                "runtime_error_category": getattr(error, "code", type(error).__name__),
                "operational_database_modified": False,
                "mqtt_device_execution": False,
            })
            return 2

    if args.command == "evaluate-next-action-taxonomy":
        try:
            result = evaluate_r5_1_taxonomy(
                args.features,
                property_id_pseudo=args.property_id_pseudo,
                metadata_path=args.feature_metadata,
                report_path=args.report,
            )
            _json(result)
            return 0
        except Exception as error:
            _json({
                "runtime_status": "R5_1_TAXONOMY_NOT_OBSERVED",
                "runtime_error_category": getattr(error, "code", type(error).__name__),
                "models_trained": False,
                "operational_database_modified": False,
                "mqtt_device_execution": False,
            })
            return 2

    if args.command in {"extract", "profile"}:
        config = PipelineConfig.from_environment()
        if args.output_dir:
            config = config.model_copy(update={"output_dir": args.output_dir})
        if args.mode:
            config = config.model_copy(update={"validation_mode": args.mode})
        if args.source_label:
            config = config.model_copy(update={"source_label": args.source_label})
        if args.legacy_manifest:
            config = config.model_copy(update={"legacy_manifest": args.legacy_manifest})
        if args.owner_behavior_manifest:
            config = config.model_copy(update={"owner_behavior_manifest": args.owner_behavior_manifest})
        result = extract_schedule_events(config)
        if args.command == "profile":
            _json(result.report)
            return 0
        snapshot_path, report = write_snapshot(result.events, result.report, config.output_dir,
                                               config.dataset_version, config.schema_version,
                                               {"start": config.observation_start, "end": config.observation_end})
        _json({**report, "snapshot_path": str(snapshot_path)})
        return 0
    if args.command == "review-groups":
        config = PipelineConfig.from_environment()
        summaries = summarize_owner_behavior_groups(config, limit=args.limit)
        payload = review_summary_report(summaries, limit=args.limit)
        if args.output_json:
            args.output_json.parent.mkdir(parents=True, exist_ok=True)
            args.output_json.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n",
                                        encoding="utf-8")
        _json(payload)
        return 0
    if args.command == "prepare-owner-manifest":
        config = PipelineConfig.from_environment()
        summaries = summarize_owner_behavior_groups(config, limit=args.limit)
        approvals = [OwnerBehaviorApproval(
            group_id=summary.group_id,
            review_classification="AMBIGUOUS",
            review_reason="Generated review group; explicit human attestation is still required.",
        ) for summary in summaries]
        manifest = build_owner_behavior_manifest(
            summaries,
            approvals,
            source_schema_version=args.source_schema_version or config.source_schema_version or "NOT_OBSERVED",
            created_at_utc=datetime.now(timezone.utc),
        )
        write_owner_behavior_manifest(manifest, args.output)
        _json({
            "manifest_path": str(args.output),
            "review_status": manifest.review_status,
            "entry_count": len(manifest.entries),
            "content_sha256": manifest.content_sha256,
            "approval_required": True,
        })
        return 0
    if args.command == "review-sessions":
        config = PipelineConfig.from_environment()
        try:
            result = segment_owner_behavior_sessions(
                config,
                parent_group_limit=args.parent_groups,
                max_sessions=args.max_sessions,
            )
            payload = review_session_report(result)
        except Exception as error:  # pragma: no cover - depends on runtime datasource
            # Do not print psycopg exception text: connection errors can echo
            # host/user details and must never risk exposing a URL/credential.
            payload = {
                "review_mode": "OWNER_BEHAVIOR_SESSION_REVIEW",
                "policy": "OWNER_ATTESTED_OFFLINE_RESEARCH_ONLY",
                "runtime_status": "RAW_SESSION_ROWS_NOT_OBSERVED",
                "runtime_error_category": (
                    error.code if isinstance(error, DataSourceConfigurationError)
                    else type(error).__name__
                ),
                "subgroups": [],
                "parent_group_status": {label: "PARTIAL" for label in ("A", "B", "C", "D")},
                "approval_required": True,
                "approved_scopes": 0,
                "unapproved_rows_admitted": 0,
                "manifest_status": "PENDING_REVIEW",
                "next_action": "RETRY_READ_ONLY_REVIEW_WHEN_DATASOURCE_IS_AVAILABLE",
                "datasource": {
                    **config.datasource_presence(),
                    "source": config.datasource_source(),
                },
            }
            if isinstance(error, DataSourceConfigurationError):
                # The exception message contains only the safe error code and
                # missing variable names; never include the original error.
                payload["configuration_error"] = str(error)
        if args.output_json:
            args.output_json.parent.mkdir(parents=True, exist_ok=True)
            args.output_json.write_text(
                json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8"
            )
        _json(payload)
        return 0 if payload.get("runtime_status") != "RAW_SESSION_ROWS_NOT_OBSERVED" else 2
    if args.command == "classify-timing":
        payload = classify_timing_file(args.input)
        write_timing_classification(payload, args.output_json)
        _json({
            "output_json": str(args.output_json),
            "total_sessions": payload["total_sessions"],
            "yes_candidate_sessions": payload["yes_candidate_sessions"],
            "no_candidate_sessions": payload["no_candidate_sessions"],
            "unsure_sessions": payload["unsure_sessions"],
            "approval_required": payload["approval_required"],
            "manifest_status": payload["manifest_status"],
        })
        return 0
    if args.command == "approve-owner-behavior":
        classification_payload = _load_approved_review_payload(args.classification, args.parent_manifest)
        manifest = None
        try:
            manifest = load_approved_manifest(
                args.manifest,
                source_classification_path=args.classification,
            )
            config = PipelineConfig.from_environment()
            events, extraction_report = extract_approved_events(
                config, classification_payload, args.parent_manifest, manifest
            )
            snapshot_metadata = write_approved_snapshot(
                events, args.snapshot, args.snapshot_metadata,
                manifest_path=args.manifest,
                source_classification_path=args.classification,
                report=extraction_report,
            )
            baseline_config = BaselineConfig(
                validation_mode="OWNER_BEHAVIOR_VALIDATION",
                allowed_data_environments=("DEVELOPMENT",),
            )
            closure = evaluate_per_property(events, baseline_config)
            payload = {
                "manifest": manifest,
                "snapshot": snapshot_metadata,
                "baseline": closure["baseline"],
                "chronological_evaluation": closure["chronological_evaluation"],
                "readiness": closure["readiness"],
                "collection_loop_action": closure["collection_loop_action"],
                "approval_required": True,
                "manifest_status": "OWNER_CONFIRMED_OFFLINE_RESEARCH",
            }
            _json(payload)
            return 0
        except Exception as error:  # pragma: no cover - datasource dependent
            safe_category = (
                error.code if isinstance(error, DataSourceConfigurationError)
                else error.code if isinstance(error, ApprovedSnapshotError)
                else type(error).__name__
            )
            failure_payload = {
                "manifest": manifest,
                "snapshot": None,
                "baseline": None,
                "chronological_evaluation": None,
                "readiness": {
                    "approved_data_pipeline": "NOT_READY",
                    "baseline_evaluation": "NOT_READY",
                    "PER_PROPERTY_MODEL_READINESS": "NOT_READY",
                },
                "runtime_status": "APPROVED_SNAPSHOT_NOT_OBSERVED",
                "runtime_error_category": safe_category,
                "approval_required": True,
                "manifest_status": "OWNER_CONFIRMED_OFFLINE_RESEARCH",
                "operational_database_modified": False,
                "production_provenance_modified": False,
            }
            if isinstance(error, DataSourceConfigurationError):
                failure_payload["configuration_error"] = str(error)
            if isinstance(error, ApprovedSnapshotError):
                failure_payload["runtime_error_code"] = error.code
                failure_payload["runtime_error_detail"] = error.detail
            _json(failure_payload)
            return 2
    if args.command == "audit-approved-owner-behavior":
        classification_payload = _load_approved_review_payload(args.classification, args.parent_manifest)
        manifest = None
        try:
            manifest = load_approved_manifest(
                args.manifest,
                source_classification_path=args.classification,
            )
            config = PipelineConfig.from_environment()
            audit = audit_approved_legacy_scopes(
                config,
                classification_payload,
                args.parent_manifest,
                manifest,
                diagnostic_window_seconds=args.diagnostic_window_seconds,
            )
            audit["manifest_status"] = "OWNER_CONFIRMED_OFFLINE_RESEARCH"
            audit["approval_required"] = True
            if args.output_json:
                args.output_json.parent.mkdir(parents=True, exist_ok=True)
                args.output_json.write_text(
                    json.dumps(audit, indent=2, sort_keys=True) + "\n", encoding="utf-8"
                )
            _json(audit)
            return 0
        except Exception as error:  # pragma: no cover - datasource dependent
            safe_category = (
                error.code if isinstance(error, DataSourceConfigurationError)
                else error.code if isinstance(error, ApprovedSnapshotError)
                else type(error).__name__
            )
            failure_payload = {
                "audit_mode": "READ_ONLY_APPROVED_LEGACY_SCOPE_RECONSTRUCTION",
                "approved_scopes_audited": 0,
                "expected_commands": 372 if manifest is None else manifest.get("approved_command_count", 0),
                "runtime_status": "APPROVED_SCOPE_AUDIT_NOT_OBSERVED",
                "runtime_error_category": safe_category,
                "snapshot_created": False,
                "operational_database_modified": False,
                "production_provenance_modified": False,
            }
            if isinstance(error, DataSourceConfigurationError):
                failure_payload["configuration_error"] = str(error)
            if isinstance(error, ApprovedSnapshotError):
                failure_payload["runtime_error_code"] = error.code
                failure_payload["runtime_error_detail"] = error.detail
            if args.output_json:
                args.output_json.parent.mkdir(parents=True, exist_ok=True)
                args.output_json.write_text(
                    json.dumps(failure_payload, indent=2, sort_keys=True) + "\n", encoding="utf-8"
                )
            _json(failure_payload)
            return 2
    if args.command == "audit-final-six-source-rows":
        classification_payload = _load_approved_review_payload(args.classification, args.parent_manifest)
        manifest = None
        try:
            manifest = load_approved_manifest(
                args.manifest,
                source_classification_path=args.classification,
            )
            config = PipelineConfig.from_environment()
            audit = audit_final_six_source_rows(
                config,
                classification_payload,
                args.parent_manifest,
                manifest,
            )
            if args.output_json:
                args.output_json.parent.mkdir(parents=True, exist_ok=True)
                args.output_json.write_text(
                    json.dumps(audit, indent=2, sort_keys=True) + "\n", encoding="utf-8"
                )
            _json(audit)
            return 0
        except Exception as error:  # pragma: no cover - datasource dependent
            safe_category = (
                error.code if isinstance(error, DataSourceConfigurationError)
                else error.code if isinstance(error, ApprovedSnapshotError)
                else type(error).__name__
            )
            failure_payload = {
                "audit_mode": "READ_ONLY_FINAL_SIX_SOURCE_ROW_EXISTENCE",
                "runtime_status": "FINAL_SIX_SOURCE_AUDIT_NOT_OBSERVED",
                "runtime_error_category": safe_category,
                "operational_database_modified": False,
                "production_provenance_modified": False,
                "review_artifact_can_serve_as_immutable_offline_source": False,
            }
            if isinstance(error, DataSourceConfigurationError):
                failure_payload["configuration_error"] = str(error)
            if isinstance(error, ApprovedSnapshotError):
                failure_payload["runtime_error_code"] = error.code
                failure_payload["runtime_error_detail"] = error.detail
            if args.output_json:
                args.output_json.parent.mkdir(parents=True, exist_ok=True)
                args.output_json.write_text(
                    json.dumps(failure_payload, indent=2, sort_keys=True) + "\n", encoding="utf-8"
                )
            _json(failure_payload)
            return 2
    if args.command == "refresh-owner-behavior-candidates":
        try:
            config = PipelineConfig.from_environment().model_copy(update={
                "validation_mode": "OWNER_BEHAVIOR_VALIDATION",
                "source_label": "incremental-owner-behavior",
            })
            boundary = derive_incremental_boundary(
                args.previous_snapshot_metadata, *args.previous_artifact,
                overlap_seconds=args.overlap_seconds,
            )
            prior_fingerprints = collect_reviewed_command_fingerprints(*args.previous_artifact)
            sessions, report = discover_incremental_sessions(
                config, boundary, prior_fingerprints=prior_fingerprints,
                parent_group_limit=args.parent_groups, max_sessions=args.max_sessions,
            )
            key = config.pseudonym_key.get_secret_value() if config.pseudonym_key else None
            payload = build_incremental_review_artifact(
                sessions, report, version=args.version,
                predecessor_path=args.previous_artifact[0] if args.previous_artifact else None,
                source_checksum=_checksum_path(args.previous_snapshot_metadata),
                pseudonym_key=key,
            )
            write_immutable_json(payload, args.output_json)
            _json({
                "output_json": str(args.output_json),
                "new_review_candidates": len(payload.get("subgroups", [])),
                "new_eligible_commands": report.get("new_eligible_commands", 0),
                "approval_required": True,
                "operational_database_modified": False,
            })
            return 0
        except Exception as error:
            failure_payload = {
                "runtime_status": "INCREMENTAL_CANDIDATES_NOT_OBSERVED",
                "runtime_error_category": error.code if isinstance(error, DataSourceConfigurationError) else type(error).__name__,
                "operational_database_modified": False,
            }
            if isinstance(error, ReadOnlyQueryError):
                failure_payload.update(error.diagnostics())
            _json(failure_payload)
            return 2
    if args.command == "prepare-owner-behavior-review":
        payload = json.loads(args.input.read_text(encoding="utf-8"))
        prepared = prepare_incremental_review(payload, version=args.version)
        write_immutable_json(prepared, args.output_json)
        _json({
            "output_json": str(args.output_json),
            "review_candidates": len(prepared.get("subgroups", [])),
            "approval_required": True,
            "manifest_status": "PENDING_REVIEW",
        })
        return 0
    if args.command == "approve-owner-behavior-review":
        review_payload = json.loads(args.review.read_text(encoding="utf-8"))
        decisions_payload = json.loads(args.decisions.read_text(encoding="utf-8"))
        decisions: dict[str, str] = {}
        if isinstance(decisions_payload, Mapping):
            raw_decisions = decisions_payload.get("decisions", decisions_payload)
            if isinstance(raw_decisions, Mapping):
                decisions = {str(key): str(value) for key, value in raw_decisions.items()}
            elif isinstance(raw_decisions, list):
                decisions = {
                    str(item.get("stable_session_id") or item.get("session_id")): str(item.get("decision"))
                    for item in raw_decisions if isinstance(item, Mapping)
                }
        elif isinstance(decisions_payload, list):
            decisions = {
                str(item.get("stable_session_id") or item.get("session_id")): str(item.get("decision"))
                for item in decisions_payload if isinstance(item, Mapping)
            }
        manifest = build_incremental_manifest(
            review_payload, decisions,
            previous_manifest_path=args.previous_manifest,
            output_version=args.version,
        )
        write_immutable_json(manifest, args.output)
        _json({
            "manifest": str(args.output),
            "manifest_version": manifest["manifest_version"],
            "approved_new_commands": manifest["new_approved_command_count"],
            "approval_required": False,
            "operational_database_modified": False,
        })
        return 0
    if args.command == "refresh-owner-behavior-readiness":
        forensic_trace: dict[str, Any] = {}
        try:
            config = PipelineConfig.from_environment().model_copy(update={
                "validation_mode": "OWNER_BEHAVIOR_VALIDATION",
            })
            manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
            forensic_trace["READ_V1_PARQUET"] = {"path": str(args.previous_snapshot)}
            previous_events = read_snapshot(args.previous_snapshot)
            forensic_trace["READ_V1_PARQUET"].update({
                "row_count": len(previous_events),
                "schema": snapshot_arrow_schema(args.previous_snapshot),
            })
            forensic_trace["VALIDATE_V1_SCHEMA"] = {
                "schema_version": read_snapshot_metadata(args.previous_snapshot).get("schema_version"),
            }
            forensic_trace["READ_V1_METADATA"] = {"path": str(args.previous_snapshot_metadata)}
            previous_metadata = read_snapshot_metadata(args.previous_snapshot_metadata)
            forensic_trace["READ_V1_METADATA"].update({
                "schema_version": previous_metadata.get("schema_version"),
                "row_count": previous_metadata.get("row_count"),
            })
            forensic_trace["EXTRACT_INCREMENTAL_APPROVED_ROWS"] = {"stage": "START"}
            new_events = extract_incremental_approved_events(config, manifest)
            forensic_trace["EXTRACT_INCREMENTAL_APPROVED_ROWS"] = {"row_count": len(new_events)}
            # Validate the one-row incremental representation independently
            # before combining it with the immutable V1 history.  This keeps
            # Arrow/Polars inference from deciding the contract based on
            # nullable columns in a single new row.
            incremental_table = build_event_arrow_table(new_events)
            forensic_trace["BUILD_INCREMENTAL_ARROW_TABLE"] = arrow_schema_summary(incremental_table)
            incremental_canonical = cast_arrow_table_to_canonical(
                incremental_table, stage="CAST_INCREMENTAL_TO_CANONICAL",
            )
            forensic_trace["CAST_INCREMENTAL_TO_CANONICAL"] = arrow_schema_summary(incremental_canonical)
            forensic_trace["CAST_V1_TO_CANONICAL"] = {
                "schema_version": forensic_trace["VALIDATE_V1_SCHEMA"].get("schema_version"),
                "row_count": len(previous_events),
            }
            forensic_trace["DEDUPLICATE_EVENT_IDS"] = {"stage": "START"}
            all_events, added_count = merge_snapshot_events(previous_events, new_events)
            forensic_trace["DEDUPLICATE_EVENT_IDS"] = {
                "v1_rows": len(previous_events),
                "new_unique_approved_rows": added_count,
                "duplicate_dataset_event_ids": 0,
            }
            forensic_trace["CONCAT_TABLES"] = {"row_count": len(all_events)}
            forensic_trace["SORT_CANONICAL_DATASET"] = {"stage": "IN_WRITER"}
            forensic_trace["WRITE_V2_PARQUET"] = {"stage": "ATOMIC_TEMPORARY_WRITE"}
            metadata = write_incremental_snapshot(
                all_events, args.snapshot, args.snapshot_metadata,
                manifest_path=args.manifest,
                previous_snapshot_metadata_path=args.previous_snapshot_metadata,
            )
            forensic_trace["READ_BACK_V2"] = {"status": "PASS", "row_count": metadata.get("row_count")}
            forensic_trace["BASELINE_EVALUATION"] = {"stage": "START"}
            closure = refresh_readiness(all_events)
            forensic_trace["BASELINE_EVALUATION"] = {"status": "PASS"}
            forensic_trace["CHRONOLOGICAL_EVALUATION"] = {"status": "PASS"}
            forensic_trace["READINESS_EVALUATION"] = {"status": "PASS"}
            report = {
                "snapshot": metadata,
                "new_event_count": added_count,
                "total_event_count": len(all_events),
                "duplicate_event_count": 0,
                "baseline": closure["baseline"],
                "chronological_evaluation": closure["chronological_evaluation"],
                "readiness": closure["readiness"],
                "approved_data_pipeline": closure["readiness"].get("approved_data_pipeline"),
                "baseline_evaluation": closure["readiness"].get("baseline_evaluation"),
                "PER_PROPERTY_MODEL_READINESS": closure["readiness"].get("PER_PROPERTY_MODEL_READINESS"),
                "operational_database_modified": False,
                "production_provenance_modified": False,
                "model_training_started": False,
                "runtime_status": "SUCCESS",
                "forensic_trace": forensic_trace,
            }
            write_immutable_json(report, args.output_json)
            _json(report)
            return 0
        except Exception as error:
            failure_payload = {
                "runtime_status": "READINESS_NOT_OBSERVED",
                "runtime_error_category": error.code if isinstance(error, DataSourceConfigurationError) else type(error).__name__,
                "operational_database_modified": False,
                "model_training_started": False,
            }
            if isinstance(error, SnapshotSchemaError):
                failure_payload.update(error.diagnostics())
            failure_payload["forensic_trace"] = forensic_trace
            _json(failure_payload)
            return 2
    events = read_snapshot(args.input)
    snapshot_mode = read_snapshot_metadata(args.input).get("validation_mode", "PRODUCTION")
    mode = args.mode or snapshot_mode
    if args.command == "baseline":
        result = detect_routines(events, BaselineConfig(
            validation_mode=mode,
            allowed_data_environments=("PRODUCTION",) if mode == "PRODUCTION" else ("DEVELOPMENT",),
        ))
        payload = {"status": result.status, "abstention_reason": result.abstention_reason,
                   "candidates": result.candidates, "config": result.config}
        if args.output_json:
            args.output_json.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        _json(payload)
        return 0
    if args.command == "readiness":
        config = BaselineConfig(validation_mode=mode,
                                allowed_data_environments=("PRODUCTION",) if mode == "PRODUCTION" else ("DEVELOPMENT",))
        payload = {"validation_mode": mode, **assess_readiness(events, config)}
        if args.output_json:
            args.output_json.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        _json(payload)
        return 0
    if args.command == "sweep":
        _json({"validation_mode": mode, "results": parameter_sweep(events, development_sweep_configs(mode))})
        return 0
    config = BaselineConfig(validation_mode=mode,
                            allowed_data_environments=("PRODUCTION",) if mode == "PRODUCTION" else ("DEVELOPMENT",))
    _json(run_temporal_backtest(events, config, holdout_days=args.holdout_days))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
