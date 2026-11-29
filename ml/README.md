# CASAHOST ML / R2

This is the offline, read-only data project for M10-R2. It creates a
privacy-safe Parquet snapshot from PostgreSQL and runs a deterministic
Schedule Opportunity routine detector. It does not train a model, write
operational data, or execute home actions.

```text
python -m venv .venv
.venv/Scripts/python -m pip install -e ".[dev]"
.venv/Scripts/python -m casahost_ml extract --output-dir artifacts
.venv/Scripts/python -m casahost_ml baseline --input artifacts/<snapshot>.parquet
.venv/Scripts/python -m pytest
```

## R15.1 generative foundation

Install the optional generative dependencies and run the deterministic,
TEST_ONLY multilingual/intent contract fixture:

```text
.venv/Scripts/python -m pip install -e ".[generative]"
.venv/Scripts/python -m casahost_ml generative-evaluate \
  --output-json artifacts/generative/r15_1_evaluation.json
```

This uses LangGraph with provider-neutral contracts and no execution tools.
Hosted-provider credentials are read only from environment variables; without
an API key the hosted runtime is reported as not configured and deterministic
providers are used for engineering tests. See
`docs/m10/M10-R15.1-GENERATIVE-FOUNDATION.md`.

R3.4 adds a read-only human-review package for ambiguous historical groups:

```text
.venv/Scripts/python -m casahost_ml review-groups --limit 4 --output-json discovery/owner_behavior_review_groups.v2.json
.venv/Scripts/python -m casahost_ml prepare-owner-manifest --limit 4 --output discovery/owner_behavior_validation_manifest.v2.json
```

The generated manifest is intentionally `PENDING_REVIEW` and records only
bounded `AMBIGUOUS` scopes until an Owner provides an explicit attestation.
Use `build_owner_behavior_manifest` with `OwnerBehaviorApproval` to record a
`OWNER_ATTESTED_OFFLINE_RESEARCH` approval.  Partial date ranges and explicit
test/script command exclusions are supported.  This artifact can never be
used by production extraction, and it never updates operational PostgreSQL.

Configure the dedicated read-only datasource before extraction. The
preferred configuration uses all six separate variables (the password is
passed to psycopg as a keyword parameter, never concatenated into a URL):

```text
CASAHOST_ML_DB_HOST
CASAHOST_ML_DB_PORT
CASAHOST_ML_DB_NAME
CASAHOST_ML_DB_USER
CASAHOST_ML_DB_PASSWORD
CASAHOST_ML_DB_SSLMODE
```

When the complete set is present it takes precedence over the backwards-
compatible `CASAHOST_ML_DATABASE_URL` fallback. If neither configuration is
complete, extraction fails with `ML_DATASOURCE_CONFIG_MISSING` and reports
only missing variable names. The extractor inventories the target schema first and reports
pre-V29 operational databases as legacy-unclassified rather than guessing
environment, controller source, or Property timezone. R3.2 also supports a
separate, bounded `CONTROLLED_VALIDATION_LEGACY` mode through a reviewed
manifest; production extraction cannot consume that manifest. R3.3 adds the
separate, review-gated `OWNER_BEHAVIOR_VALIDATION` mode for non-production
Owner-intent research, including simulator-targeted interactions. Its
checksummed manifest cannot affect production extraction. Never commit
credentials or generated artifacts.

## R3.4A bounded session review

When the broad R3.4 groups contain mixed manual and development/test traffic,
segment them before asking for approval:

```text
.venv/Scripts/python -m casahost_ml review-sessions --parent-groups 4 --output-json discovery/owner_behavior_session_review.v1.json
```

The command is read-only and emits local-date/session-bounded subgroups with
safe interval and test-pattern evidence. Every subgroup remains
`owner_decision = REQUIRED`; no manifest or baseline is changed. See
`docs/m10/M10-R3.4A-HUMAN-SESSION-REVIEW.md` for decision semantics.

Apply the separate Owner-attested timing classification (also read-only)
after a session-review artifact exists:

```text
.venv/Scripts/python -m casahost_ml classify-timing --input discovery/owner_behavior_session_review.v1.json --output-json discovery/owner_behavior_timing_classification.v1.json
```

This emits `YES_CANDIDATE`, `NO_CANDIDATE`, or `UNSURE` labels only. It does
not alter `owner_decision`, approve scopes, or update any manifest.

## R3.4C owner-attested offline snapshot

After the Owner confirmation has produced
`discovery/owner_behavior_approved_manifest.v1.json`, run the immutable
approved-only snapshot, baseline, chronological evaluation, and per-property
readiness closure:

```text
.venv/Scripts/python -m casahost_ml approve-owner-behavior \
  --classification discovery/owner_behavior_timing_classification.v1.json \
  --manifest discovery/owner_behavior_approved_manifest.v1.json \
  --parent-manifest discovery/owner_behavior_validation_manifest.v2.json \
  --snapshot snapshots/owner_behavior_validation_v1.parquet \
  --snapshot-metadata snapshots/owner_behavior_validation_v1.metadata.json
```

This command is `OWNER_ATTESTED_OFFLINE_RESEARCH_ONLY`: it loads the approved
manifest as the authoritative scope, admits only its approved session IDs,
requires exactly 372 source rows, labels the artifact `NON_PRODUCTION`, and
evaluates each property independently. It leaves PostgreSQL provenance
untouched and fails closed if the datasource, manifest, scope, or count is
invalid. Snapshot outputs are intentionally ignored by Git.

Reviewed subgroup labels such as `A-02` are not used as lineage keys. New
session-review artifacts include deterministic `review_scope_fingerprint`
and opaque command fingerprints; appended source history therefore cannot
shift an approved scope. Older second-resolution review artifacts are
migrated to deterministic `LEGACY_METADATA_SCOPE` fingerprints and use a
one-second half-open end bucket to preserve PostgreSQL sub-second timestamps.
Missing or duplicate exact command membership still fails closed.

For a complete legacy audit that evaluates all approved scopes without
creating a snapshot, run:

```text
.venv/Scripts/python -m casahost_ml audit-approved-owner-behavior \
  --classification discovery/owner_behavior_timing_classification.v1.json \
  --manifest discovery/owner_behavior_approved_manifest.v1.json \
  --parent-manifest discovery/owner_behavior_validation_manifest.v2.json \
  --output-json discovery/owner_behavior_approved_scope_audit.v1.json
```

The audit reports every `MATCH`, `MISSING`, `EXTRA`, and `AMBIGUOUS` scope,
including bounded A-59 diagnostics, and is read-only.

For frozen v1 timing classifications, the command restores the omitted
action distribution and Property timezone from the immutable sibling session
review artifact. This is a projection repair only: the timing artifact,
approval decisions, timestamps, and operational database remain unchanged.

## R4 immutable feature contracts

R4 builds two independent, per-property feature artifacts from an existing
Parquet snapshot. The source snapshot is read-only; no model is trained and no
operational data is written.

```text
.venv/Scripts/python -m casahost_ml build-next-action-features \
  --snapshot snapshots/owner_behavior_validation_v2.parquet \
  --snapshot-metadata snapshots/owner_behavior_validation_v2.metadata.json \
  --property <property-pseudo> \
  --output features/next-action/property_<property-pseudo>/next_action_features_v1.parquet

.venv/Scripts/python -m casahost_ml build-schedule-opportunity-features \
  --snapshot snapshots/owner_behavior_validation_v2.parquet \
  --snapshot-metadata snapshots/owner_behavior_validation_v2.metadata.json \
  --property <property-pseudo> \
  --output features/schedule-opportunity/property_<property-pseudo>/schedule_opportunity_features_v1.parquet
```

Each output has an adjacent immutable metadata sidecar with source checksum,
schema checksum, content checksum, property scope, validation mode, and
point-in-time status. Re-running with the same source produces the same
Parquet content checksum; an existing output path is never overwritten.

## R5 next-action model gate

R5 evaluates the prediction-specific readiness policy before loading any model
dependency. The current V2 property is intentionally `DATA_NOT_READY` because
rare target classes and low chronological holdout coverage do not support a
defensible model yet:

```text
.venv/Scripts/python -m casahost_ml train-next-action-model \
  --features artifacts/r4-real-2/next_action_features_v1.parquet \
  --feature-metadata artifacts/r4-real-2/next_action_features_v1.metadata.json \
  --property <property-pseudo> \
  --model-root models \
  --report artifacts/r5-readiness.json
```

The optional `model` extra contains XGBoost, scikit-learn, and MLflow. No
model artifact is created until chronological readiness, baseline comparison,
and validation gates pass. R5 has no Spring, MQTT, device, or recommendation
integration.

## R5.3 local model runtime

Install the reproducible model runtime inside the project virtualenv (never
system Python):

```powershell
Set-Location ml
.\.venv\Scripts\python.exe -m pip install -e ".[model]"
.\.venv\Scripts\python.exe -c "import numpy,scipy,sklearn,xgboost,mlflow,pandas,pyarrow,polars; print('runtime imports PASS')"
.\.venv\Scripts\python.exe -m pip check
```

Run the first property-scoped training/evaluation with local file tracking:

```powershell
.\ml\.venv\Scripts\python.exe -m casahost_ml train-next-action-model `
  --features ml/artifacts/r4-real-2/next_action_features_v1.parquet `
  --feature-metadata ml/artifacts/r4-real-2/next_action_features_v1.metadata.json `
  --property pro_765e60a22d9cf236aff0b77f `
  --model-root ml/artifacts/r5_3-models `
  --report ml/artifacts/r5_3-real-model-report.json `
  --tracking-uri file:mlruns
```

R5.3 creates only property-scoped offline artifacts and local MLflow runs.
The action ranker and time estimator are evaluated independently; the
parameter estimator remains `DATA_NOT_READY` until its frozen support gate is
met. No model serves requests or executes a home action.

## R8 private inference service

The internal FastAPI service is advisory only. It loads immutable,
property-scoped R5/R6 artifacts and delegates personalized policy to the
frozen R7 engine. It does not connect to PostgreSQL, MQTT, controllers, or
Spring and it does not execute a home action. Set
`CASAHOST_ML_SERVICE_TOKEN` before using authenticated routes.

```text
.venv/Scripts/python -m uvicorn casahost_ml.api.app:app --host 127.0.0.1 --port 8000
GET  /health/live
GET  /health/ready
POST /internal/v1/properties/{property_id}/predictions/next-action
POST /internal/v1/properties/{property_id}/recommendations/schedule-opportunity
POST /internal/v1/properties/{property_id}/decisions/personalized
GET  /internal/v1/properties/{property_id}/models/status
GET  /metrics
```

The service is intended for a private network. No CORS policy is enabled and
the Docker Compose file publishes no host port; an internal gateway may route
to the service after authenticating the caller. Normal model abstentions and
`DATA_NOT_READY` states are successful HTTP responses, while invalid
requests, authentication failures, and corrupted artifacts use the safe
error taxonomy.

## R13 monitoring and observability

Install the optional monitoring dependencies in the project environment:

```powershell
.\.venv\Scripts\python.exe -m pip install -e ".[observability]"
```

The FastAPI `/metrics` endpoint is authenticated and uses only bounded labels.
Spring exposes protected aggregate gateway, shadow, and recommendation
expositions. Local Prometheus, Grafana, and OpenTelemetry Collector
configuration is under `observability/`; it is private-network only and uses
an ignored Docker secret for the FastAPI scrape token.

Run the artifact-backed real-property report without operational writes:

```powershell
.\.venv\Scripts\python.exe -m casahost_ml observability-report `
  --property pro_765e60a22d9cf236aff0b77f `
  --reports-root artifacts `
  --output-json artifacts/r13-real-property-monitoring.json
```

The report keeps R10 qualification, R11 feedback, R12 lifecycle, and
Evidently drift/data-readiness states separate. A `POTENTIAL_DRIFT` result is
only a signal for R12 policy evaluation; it never retrains or activates a
model. See `docs/m10/M10-R13-PRODUCTION-MONITORING-OBSERVABILITY.md` for the
operator runbook and privacy boundary.

## M10 recommendation and prediction readiness

Generate the sanitized, read-only readiness artifact from the repository
artifacts and immutable snapshots:

```powershell
.\.venv\Scripts\python.exe -m casahost_ml m10-readiness `
  --artifacts-root artifacts `
  --snapshots-root snapshots `
  --output-json evaluation/m10_recommendation_data_readiness.json
```

This command does not train, promote, activate, or execute a model. It keeps
owner-attested/offline research data separate from real production provenance,
reports property-scoped blocking reasons, and preserves `DATA_NOT_READY` when
the serving registry or feedback evidence is absent.

## R15.2 read-only Spring assistant tools

R15.2 adds a provider-neutral `ReadOnlySpringToolClient` and LangGraph routing
for the seven allowlisted Spring tools. Configure the private gateway with
`CASAHOST_AI_GATEWAY_BASE_URL`, `CASAHOST_AI_SERVICE_TOKEN` and
`CASAHOST_AI_TOOL_TIMEOUT_SECONDS`. The service token is a `SecretStr`; it is
never logged or returned to the Owner application. Use an opaque context issued
by Spring after Owner authorization:

```python
from casahost_ml.generative.graph import run_assistant_turn
from casahost_ml.generative.tools import ReadOnlySpringToolClient, AssistantToolContextV1

client = ReadOnlySpringToolClient.from_environment()
response, state = run_assistant_turn(
    "wach daw dyal salon cha3el?",
    tool_client=client,
    assistant_context=context_from_spring,
)
```

Actions remain blocked in R15.2. Tool calls are typed, bounded and
property-scoped; ambiguous entities ask for clarification and unknown state is
not converted to `OFF`. `DeterministicToolClient` provides TEST_ONLY routing
coverage without a backend or real credentials. See
`docs/m10/M10-R15.2-SECURE-TOOL-GATEWAY.md`.
