from __future__ import annotations

"""Owner-approved offline snapshot pipeline.

The approval manifest is an offline overlay over the timing-classification
artifact.  Raw PostgreSQL provenance is never rewritten.  Snapshot creation
requires exact bounded command rows from the read-only source; it refuses to
guess when the public session artifact cannot identify them exactly.
"""

import hashlib
import json
from collections import Counter
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Any, Mapping
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from casahost_ml.config import PipelineConfig
from casahost_ml.extraction.owner_behavior_sessions import (
    SESSION_ROWS_SQL,
    _Command,
    _parse_commands,
)
from casahost_ml.extraction.normalize import normalize_action
from casahost_ml.extraction.postgres import _connect
from casahost_ml.extraction.pseudonymize import pseudonym
from casahost_ml.extraction.review_identity import (
    command_fingerprint,
    identity_quality,
    review_scope_fingerprint,
)
from casahost_ml.schemas import ScheduleOpportunityEvent


APPROVAL_POLICY = "OWNER_ATTESTED_OFFLINE_RESEARCH_ONLY"
EXPECTED_APPROVED_SESSION_COUNT = 264
EXPECTED_APPROVED_COMMAND_COUNT = 372
EXPECTED_REJECTED_SESSION_COUNT = 2
EXPECTED_REJECTED_COMMAND_COUNT = 6
EXPECTED_EXCLUDED_SESSION_COUNT = 25
EXPECTED_EXCLUDED_COMMAND_COUNT = 238


# Raw, SELECT-only lineage audit.  Unlike SESSION_ROWS_SQL this uses LEFT
# JOINs and no status/provenance/action predicates so a missing relationship
# or a filtered command is still observable during diagnosis.  Payloads are
# held in memory only and are never emitted in the report.
SOURCE_ROW_AUDIT_SQL = """
SELECT c.id AS command_id,
       c.controllable_device_id AS device_id,
       d.controller_node_id,
       d.property_id,
       d.room_id,
       d.device_type,
       d.display_name AS device_name,
       c.capability_code,
       c.parameters,
       c.requested_at,
       c.status,
       c.requested_by_user_id,
       c.scene_execution_id,
       c.request_id,
       c.data_environment,
       c.physical_source,
       p.timezone,
       cap.allowed_values_json,
       cap.min_value,
       cap.max_value,
       cn.controller_type,
       cn.physical_source AS controller_physical_source
FROM device_commands c
LEFT JOIN controllable_devices d ON d.id = c.controllable_device_id
LEFT JOIN housings p ON p.id = d.property_id
LEFT JOIN device_capabilities cap
       ON cap.controllable_device_id = d.id
      AND cap.capability_code = c.capability_code
LEFT JOIN controller_nodes cn ON cn.id = d.controller_node_id
ORDER BY c.requested_at, c.id
"""


class ApprovedSnapshotError(ValueError):
    """Safe error for an unverifiable approved snapshot boundary."""

    def __init__(self, code: str, detail: Mapping[str, Any] | str | None = None):
        self.code = code
        if detail is None:
            self.detail: str | dict[str, Any] = code
        elif isinstance(detail, Mapping):
            self.detail = dict(detail)
        else:
            self.detail = str(detail)
        safe_detail = json.dumps(self.detail, sort_keys=True) if isinstance(self.detail, dict) else self.detail
        super().__init__(f"{code}: {safe_detail}")


def _source_checksum(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_approved_manifest(path: Path, *, source_classification_path: Path | None = None) -> dict[str, Any]:
    """Load and validate the immutable Owner decision artifact.

    The manifest, not timing classification, is the authority for inclusion.
    The source checksum is checked when its classification artifact is
    available so a changed review source cannot silently alter the scope.
    """
    try:
        manifest = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ApprovedSnapshotError("APPROVED_MANIFEST_UNREADABLE") from error
    if not isinstance(manifest, dict) or manifest.get("policy") != APPROVAL_POLICY:
        raise ApprovedSnapshotError("APPROVED_MANIFEST_POLICY_INVALID")
    required = (
        "approved_session_ids", "rejected_session_ids", "excluded_session_ids",
        "approved_session_count", "approved_command_count",
        "rejected_session_count", "rejected_command_count",
        "excluded_session_count", "excluded_command_count",
    )
    if any(key not in manifest for key in required):
        raise ApprovedSnapshotError("APPROVED_MANIFEST_FIELDS_MISSING")
    approved = [str(value) for value in manifest["approved_session_ids"]]
    rejected = [str(value) for value in manifest["rejected_session_ids"]]
    excluded = [str(value) for value in manifest["excluded_session_ids"]]
    all_ids = approved + rejected + excluded
    if len(all_ids) != len(set(all_ids)):
        raise ApprovedSnapshotError("APPROVED_MANIFEST_DUPLICATE_SESSION_ID")
    if set(approved) & (set(rejected) | set(excluded)):
        raise ApprovedSnapshotError("APPROVED_MANIFEST_APPROVAL_PARTITION_INVALID")
    if len(approved) != int(manifest["approved_session_count"]):
        raise ApprovedSnapshotError("APPROVED_MANIFEST_SESSION_COUNT_MISMATCH")
    if len(rejected) != int(manifest["rejected_session_count"]):
        raise ApprovedSnapshotError("APPROVED_MANIFEST_REJECTED_COUNT_MISMATCH")
    if len(excluded) != int(manifest["excluded_session_count"]):
        raise ApprovedSnapshotError("APPROVED_MANIFEST_EXCLUDED_COUNT_MISMATCH")
    if (
        len(approved) != EXPECTED_APPROVED_SESSION_COUNT
        or int(manifest["approved_command_count"]) != EXPECTED_APPROVED_COMMAND_COUNT
        or len(rejected) != EXPECTED_REJECTED_SESSION_COUNT
        or int(manifest["rejected_command_count"]) != EXPECTED_REJECTED_COMMAND_COUNT
        or len(excluded) != EXPECTED_EXCLUDED_SESSION_COUNT
        or int(manifest["excluded_command_count"]) != EXPECTED_EXCLUDED_COMMAND_COUNT
    ):
        raise ApprovedSnapshotError("APPROVED_MANIFEST_EXPECTED_COUNT_MISMATCH")
    if manifest.get("operational_database_modified") is not False or manifest.get("production_provenance_modified") is not False:
        raise ApprovedSnapshotError("APPROVED_MANIFEST_MUTATION_FLAG_INVALID")
    scope_map = manifest.get("review_scope_fingerprints")
    if scope_map is not None:
        if not isinstance(scope_map, Mapping) or set(scope_map) != set(all_ids):
            raise ApprovedSnapshotError("APPROVED_MANIFEST_SCOPE_IDENTITY_PARTITION_INVALID")
        if any(
            not isinstance(value, str) or len(value) != 64
            or any(character not in "0123456789abcdef" for character in value)
            for value in scope_map.values()
        ):
            raise ApprovedSnapshotError("APPROVED_MANIFEST_SCOPE_IDENTITY_INVALID")
    if source_classification_path is not None:
        expected_checksum = str(manifest.get("source_artifact_checksum") or "")
        if expected_checksum and _source_checksum(source_classification_path) != expected_checksum:
            raise ApprovedSnapshotError("APPROVED_MANIFEST_SOURCE_CHECKSUM_MISMATCH")
    return manifest


def hydrate_legacy_review_metadata(payload: Mapping[str, Any], classification_path: Path) -> dict[str, Any]:
    """Restore fields omitted by the v1 timing-classification projection.

    The timing artifact intentionally exposed a compact review table, but the
    approved reconstruction still needs the immutable session artifact's
    action distribution and Property timezone.  This adapter reads that
    sibling artifact only; it never changes either source file or operational
    provenance.  New review artifacts that already contain these fields are
    returned unchanged apart from harmless copies.
    """
    sessions = payload.get("subgroups")
    source_name = payload.get("source_review_artifact")
    if not isinstance(sessions, list) or not source_name:
        return dict(payload)
    source_path = classification_path.parent / Path(str(source_name)).name
    try:
        source_payload = json.loads(source_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ApprovedSnapshotError("LEGACY_REVIEW_METADATA_UNREADABLE") from error
    source_sessions = source_payload.get("subgroups") if isinstance(source_payload, Mapping) else None
    source_by_id = {
        str(item.get("subgroup_id")): item
        for item in (source_sessions or [])
        if isinstance(item, Mapping) and item.get("subgroup_id") is not None
    }
    fields = (
        "action_value_distribution", "property_timezone", "device_type",
        "data_environments", "physical_sources", "controller_physical_sources",
    )
    hydrated: list[dict[str, Any]] = []
    missing: list[str] = []
    for raw in sessions:
        if not isinstance(raw, Mapping):
            continue
        subgroup_id = str(raw.get("subgroup_id"))
        source = source_by_id.get(subgroup_id)
        if source is None:
            missing.append(subgroup_id)
            continue
        merged = dict(raw)
        for field in fields:
            if field not in merged or merged[field] in (None, {}, []):
                if field in source:
                    merged[field] = source[field]
        hydrated.append(merged)
    if missing:
        raise ApprovedSnapshotError(
            "LEGACY_REVIEW_METADATA_MISSING",
            {"missing_session_count": len(missing)},
        )
    result = dict(payload)
    result["subgroups"] = hydrated
    result["legacy_review_metadata_hydrated"] = True
    result["legacy_review_metadata_source"] = source_path.name
    return result


def _sessions(payload: Mapping[str, Any], label: str) -> list[Mapping[str, Any]]:
    result: list[Mapping[str, Any]] = []
    for session in payload.get("subgroups", []):
        if isinstance(session, Mapping) and session.get("timing_classification") == label:
            result.append(session)
    return result


def approved_sessions_from_manifest(
    payload: Mapping[str, Any], manifest: Mapping[str, Any],
) -> list[Mapping[str, Any]]:
    """Resolve only the IDs explicitly present in the approved manifest."""
    sessions_by_id = {
        str(session.get("subgroup_id")): session
        for session in payload.get("subgroups", [])
        if isinstance(session, Mapping) and session.get("subgroup_id") is not None
    }
    approved_ids = [str(value) for value in manifest.get("approved_session_ids", [])]
    approved = [sessions_by_id[session_id] for session_id in approved_ids if session_id in sessions_by_id]
    if len(approved) != len(approved_ids):
        missing_ids = [session_id for session_id in approved_ids if session_id not in sessions_by_id]
        raise ApprovedSnapshotError(
            "APPROVED_SESSION_METADATA_MISSING",
            {"missing_session_count": len(missing_ids)},
        )
    represented_commands = sum(
        int(session.get("successful_direct_manual_command_count") or 0)
        for session in approved
    )
    if represented_commands != int(manifest.get("approved_command_count") or 0):
        raise ApprovedSnapshotError("APPROVED_MANIFEST_SESSION_COMMAND_COUNT_MISMATCH")
    scope_map = manifest.get("review_scope_fingerprints")
    if isinstance(scope_map, Mapping):
        for session in approved:
            subgroup_id = str(session.get("subgroup_id"))
            observed = session.get("review_scope_fingerprint")
            expected = scope_map.get(subgroup_id)
            if observed is not None and expected is not None and str(observed) != str(expected):
                raise ApprovedSnapshotError("APPROVED_MANIFEST_SCOPE_IDENTITY_MISMATCH")
    return approved


def build_review_scope_identity_map(
    payload: Mapping[str, Any], parent_manifest_path: Path,
    approved_manifest: Mapping[str, Any] | None = None,
) -> dict[str, dict[str, Any]]:
    """Map every reviewed ordinal to an immutable, non-ordinal scope id.

    Existing review artifacts predate command fingerprints.  They are still
    migrated deterministically using their bounded parent scope and visible
    local-time/action evidence, and are explicitly marked
    ``LEGACY_METADATA_SCOPE``.  Newly generated artifacts carry exact command
    fingerprints and are reconstructed by membership rather than by ordinal.
    """
    parent_entries = _entry_by_parent(parent_manifest_path, payload)
    manifest_scope_map = (
        approved_manifest.get("review_scope_fingerprints")
        if isinstance(approved_manifest, Mapping)
        else None
    )
    result: dict[str, dict[str, Any]] = {}
    by_fingerprint: dict[str, str] = {}
    for raw in payload.get("subgroups", []):
        if not isinstance(raw, Mapping) or raw.get("subgroup_id") is None:
            continue
        subgroup_id = str(raw["subgroup_id"])
        parent = str(raw.get("parent_group") or "")
        entry = parent_entries.get(parent)
        if entry is None:
            raise ApprovedSnapshotError("OWNER_SCOPE_PARENT_MAPPING_MISSING")
        fingerprint = review_scope_fingerprint(raw, entry)
        if isinstance(manifest_scope_map, Mapping) and subgroup_id in manifest_scope_map:
            if raw.get("review_scope_fingerprint") and str(raw["review_scope_fingerprint"]) != str(manifest_scope_map[subgroup_id]):
                raise ApprovedSnapshotError("APPROVED_MANIFEST_SCOPE_IDENTITY_MISMATCH")
            fingerprint = str(manifest_scope_map[subgroup_id])
        previous = by_fingerprint.get(fingerprint)
        if previous is not None and previous != subgroup_id:
            raise ApprovedSnapshotError(
                "REVIEW_SCOPE_FINGERPRINT_COLLISION",
                {"first_subgroup_id": previous, "second_subgroup_id": subgroup_id},
            )
        by_fingerprint[fingerprint] = subgroup_id
        result[subgroup_id] = {
            "review_scope_fingerprint": fingerprint,
            "identity_quality": identity_quality(raw),
            "reviewed_command_fingerprints": [
                str(value) for value in (raw.get("reviewed_command_fingerprints") or [])
            ],
        }
    return result


def build_approved_manifest(payload: Mapping[str, Any], source_path: Path,
                            created_at: datetime | None = None) -> dict[str, Any]:
    """Create a reviewable manifest without changing any operational record."""
    approved = _sessions(payload, "YES_CANDIDATE")
    rejected = _sessions(payload, "NO_CANDIDATE")
    excluded = _sessions(payload, "UNSURE")
    all_session_ids = [
        str(item.get("subgroup_id"))
        for item in (*approved, *rejected, *excluded)
    ]
    if len(all_session_ids) != len(set(all_session_ids)):
        raise ValueError("DUPLICATE_SESSION_ID")

    def ids(items: list[Mapping[str, Any]]) -> list[str]:
        return [str(item["subgroup_id"]) for item in items]

    def commands(items: list[Mapping[str, Any]]) -> int:
        return sum(int(item.get("successful_direct_manual_command_count") or 0) for item in items)

    timestamp = (created_at or datetime.now(timezone.utc)).astimezone(timezone.utc)
    manifest = {
        "manifest_version": "owner-behavior-approved-v1",
        "policy": APPROVAL_POLICY,
        "created_at": timestamp.isoformat().replace("+00:00", "Z"),
        "source_classification_artifact": str(source_path),
        "source_artifact_checksum": _source_checksum(source_path),
        "owner_confirmation_policy": {
            "YES_CANDIDATE": "APPROVED",
            "NO_CANDIDATE": "REJECTED",
            "UNSURE": "EXCLUDED",
            "owner_decision_required_for_future_changes": True,
        },
        "approved_session_ids": ids(approved),
        "rejected_session_ids": ids(rejected),
        "excluded_session_ids": ids(excluded),
        "approved_session_count": len(approved),
        "approved_command_count": commands(approved),
        "rejected_session_count": len(rejected),
        "rejected_command_count": commands(rejected),
        "excluded_session_count": len(excluded),
        "excluded_command_count": commands(excluded),
        "production_provenance_modified": False,
        "operational_database_modified": False,
    }
    scope_fingerprints = {
        str(item.get("subgroup_id")): str(item.get("review_scope_fingerprint"))
        for item in (*approved, *rejected, *excluded)
        if item.get("review_scope_fingerprint")
    }
    if len(scope_fingerprints) == len(all_session_ids):
        manifest["review_scope_identity_version"] = "owner-behavior-review-scope-v1"
        manifest["review_scope_fingerprints"] = scope_fingerprints
    return manifest


def write_approved_manifest(manifest: Mapping[str, Any], output_path: Path) -> None:
    if output_path.exists():
        # Re-running the read-only command with the same source is safe and
        # should not require replacing an immutable artifact.  Metadata such
        # as ``created_at`` is intentionally allowed to differ on a retry;
        # every decision, count, policy, and source checksum must match.
        try:
            existing = json.loads(output_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as error:
            raise FileExistsError(f"approved manifest already exists: {output_path}") from error
        identity = {key: value for key, value in manifest.items() if key != "created_at"}
        existing_identity = {key: value for key, value in existing.items() if key != "created_at"}
        if existing_identity != identity:
            raise FileExistsError(f"approved manifest already exists: {output_path}")
        return
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def _parse_local_time(value: str) -> time:
    try:
        return datetime.strptime(value, "%H:%M:%S").time()
    except ValueError as error:
        raise ApprovedSnapshotError("INVALID_SESSION_TIME_BOUND") from error


def _parse_utc_query_bound(value: Any, *, field: str) -> datetime:
    """Parse a read-only SQL bound without discarding sub-second precision.

    The legacy review artifacts expose second-resolution local boundaries, but
    the PostgreSQL source stores ``requested_at`` with microseconds.  Query
    bounds therefore need to stay timezone-aware and must never be rounded
    down to a whole second before the source rows are read.
    """
    if value is None:
        raise ApprovedSnapshotError("INVALID_OUTER_QUERY_BOUND", {"field": field})
    text = str(value).strip()
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except (TypeError, ValueError) as error:
        raise ApprovedSnapshotError("INVALID_OUTER_QUERY_BOUND", {"field": field}) from error
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        # Existing CLI configuration historically accepted date/naive values.
        # Treat those as UTC for the SQL window only; local behavioral time is
        # still derived exclusively from Property's IANA timezone.
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _expand_whole_second_upper_bound(value: datetime) -> tuple[datetime, bool]:
    """Return a safe outer upper bound for a second-precision legacy value.

    The inner matcher remains half-open at ``[S, S + 1 second)``.  This helper
    only protects the database query from dropping a valid row at
    ``S + microseconds`` when a caller supplied ``...:SS`` as an exclusive
    upper bound.  It deliberately does not introduce a fuzzy tolerance.
    """
    if value.microsecond == 0:
        return value + timedelta(seconds=1), True
    return value, False


def _approved_outer_query_window(
    config: PipelineConfig,
    payload: Mapping[str, Any],
    approved_manifest: Mapping[str, Any],
) -> tuple[datetime, datetime, dict[str, Any]]:
    """Build the approved-scope outer window from authoritative review rows.

    The parent manifest is intentionally absent from this calculation.  It is
    a lineage/checksum artifact, not an authoritative time boundary; using its
    stale end can silently drop approved rows before exact matching begins.
    """
    approved = approved_sessions_from_manifest(payload, approved_manifest)
    approved_ids = [str(value) for value in approved_manifest.get("approved_session_ids", [])]
    intervals: list[tuple[str, datetime, datetime]] = []
    invalid: list[str] = []
    for session in approved:
        subgroup_id = str(session.get("subgroup_id"))
        try:
            start, end = _review_utc_interval(session)
            if end <= start:
                raise ApprovedSnapshotError("REVIEW_INTERVAL_NOT_RECONSTRUCTIBLE")
            intervals.append((subgroup_id, start, end))
        except (ApprovedSnapshotError, KeyError, TypeError, ValueError):
            invalid.append(subgroup_id)
    if invalid or len(intervals) != len(approved_ids):
        raise ApprovedSnapshotError(
            "APPROVED_SCOPE_OUTER_WINDOW_INCOMPLETE",
            {
                "configured_start": config.observation_start,
                "configured_end": config.observation_end,
                "minimum_approved_start": min((start for _, start, _ in intervals), default=None),
                "maximum_approved_end_exclusive": max((end for _, _, end in intervals), default=None),
                "affected_subgroup_ids": sorted(set(invalid) | (set(approved_ids) - {item[0] for item in intervals})),
            },
        )
    approved_start = min(start for _, start, _ in intervals)
    approved_end = max(end for _, _, end in intervals)
    # Configuration bounds are reported for auditability but cannot restrict
    # the authoritative approved set.  This intentionally fixes stale
    # observation_end values from older parent manifests.
    query_start = approved_start
    query_end = approved_end
    if query_start > approved_start or query_end < approved_end:
        raise ApprovedSnapshotError(
            "APPROVED_SCOPE_OUTER_WINDOW_INCOMPLETE",
            {
                "configured_start": config.observation_start,
                "configured_end": config.observation_end,
                "effective_start": query_start,
                "effective_end": query_end,
                "minimum_approved_start": approved_start,
                "maximum_approved_end_exclusive": approved_end,
                "affected_subgroup_ids": [item[0] for item in intervals],
            },
        )
    return query_start, query_end, {
        "configured_start": config.observation_start,
        "configured_end": config.observation_end,
        "minimum_approved_start": approved_start.isoformat(),
        "maximum_approved_end_exclusive": approved_end.isoformat(),
        "effective_start": query_start.isoformat(),
        "effective_end": query_end.isoformat(),
        "outer_window_source": "APPROVED_REVIEW_SCOPES",
        "outer_window_semantics": "superset_only_exact_inner_scope_membership",
        "parent_manifest_is_restrictive": False,
        "approved_scope_count": len(intervals),
    }


def _entry_by_parent(parent_manifest_path: Path, payload: Mapping[str, Any]) -> dict[str, Mapping[str, Any]]:
    """Map A-D to the existing bounded parent scopes, without approving them."""
    parent_payload = json.loads(parent_manifest_path.read_text(encoding="utf-8"))
    entries = parent_payload.get("entries")
    parent_groups = payload.get("parent_groups")
    if isinstance(parent_groups, list):
        labels = [str(parent.get("parent_group")) for parent in parent_groups
                  if isinstance(parent, Mapping)]
    else:
        # The timing-classification artifact records the same bounded parent
        # order as a ``by_parent_group`` mapping rather than repeating a
        # parent_groups list.  Only its explicit labels are accepted; no
        # wildcard/all-history scope is inferred.
        summaries = payload.get("by_parent_group")
        labels = sorted(str(label) for label in summaries) if isinstance(summaries, Mapping) else []
    if not isinstance(entries, list) or not labels or len(entries) != len(labels):
        raise ApprovedSnapshotError("OWNER_SCOPE_PARENT_MAPPING_UNAVAILABLE")
    mapping: dict[str, Mapping[str, Any]] = {}
    for index, label in enumerate(labels):
        entry = entries[index]
        if not isinstance(entry, Mapping):
            raise ApprovedSnapshotError("OWNER_SCOPE_PARENT_MAPPING_INVALID")
        mapping[label] = entry
    return mapping


def matches_reviewed_legacy_scope(
    command: _Command, session: Mapping[str, Any], entry: Mapping[str, Any],
) -> bool:
    """Canonical immutable membership contract for legacy reviewed scopes.

    Parent-manifest UTC bounds are deliberately not used here: they are
    lineage metadata and can be stale.  The hydrated approved review scope's
    local date/time and Property IANA timezone define the authoritative
    half-open UTC interval.
    """
    try:
        if command.property_id != int(entry["property_id"]):
            return False
        if command.device_id != int(entry["device_id"]):
            return False
        if command.controller_node_id != int(entry["controller_node_id"]):
            return False
        if command.capability != str(entry["capability_code"]).upper():
            return False
        review_start, review_end_exclusive = _review_utc_interval(session)
        if not review_start <= command.requested_at_utc < review_end_exclusive:
            return False
        expected_actions = {
            str(action) for action in (session.get("action_value_distribution") or {})
        }
        if expected_actions and command.action_token not in expected_actions:
            return False
        # New artifacts match exact reviewed command fingerprints.  This is
        # the authoritative path and cannot be shifted by later rows.
        reviewed_fingerprints = session.get("reviewed_command_fingerprints")
        if isinstance(reviewed_fingerprints, list) and reviewed_fingerprints:
            return command_fingerprint(command) in {str(value) for value in reviewed_fingerprints}
    except (KeyError, TypeError, ValueError):
        return False
    return True


def _command_matches(command: _Command, session: Mapping[str, Any], entry: Mapping[str, Any]) -> bool:
    """Compatibility wrapper for the canonical reviewed-scope matcher."""
    return matches_reviewed_legacy_scope(command, session, entry)


def _event_from_command(command: _Command, key: str | None,
                        offline_environment: str, offline_source: str) -> ScheduleOpportunityEvent:
    return ScheduleOpportunityEvent(
        dataset_event_id=pseudonym("event", command.command_id, key),
        property_id_pseudo=pseudonym("property", command.property_id, key),
        room_id_pseudo=pseudonym("room", command.room_id, key) if command.room_id is not None else None,
        device_id_pseudo=pseudonym("device", command.device_id, key),
        device_type=command.device_type,
        capability=command.capability,
        normalized_action=command.normalized_action,
        normalized_value=command.normalized_value,
        requested_at_utc=command.requested_at_utc,
        property_timezone=command.property_timezone,
        local_datetime=command.local_datetime,
        local_date=command.local_date,
        local_time=command.local_datetime.strftime("%H:%M:%S"),
        local_hour=command.local_datetime.hour,
        day_of_week=command.local_datetime.isoweekday(),
        is_weekend=command.local_datetime.isoweekday() >= 6,
        outcome="SUCCESS",
        origin="DIRECT_MANUAL_OWNER",
        # These are an explicit offline overlay from the reviewed bounded
        # parent scope.  They never update the operational row and the
        # resulting artifact remains NON_PRODUCTION research data.
        data_environment=offline_environment,
        physical_source=offline_source,
    )


def extract_approved_events(config: PipelineConfig, payload: Mapping[str, Any],
                            parent_manifest_path: Path,
                            approved_manifest: Mapping[str, Any]) -> tuple[list[ScheduleOpportunityEvent], dict[str, Any]]:
    """Read exact approved session rows from PostgreSQL, SELECT-only."""
    approved = approved_sessions_from_manifest(payload, approved_manifest)
    parent_entries = _entry_by_parent(parent_manifest_path, payload)
    query_start, query_end, outer_window = _approved_outer_query_window(
        config, payload, approved_manifest,
    )
    identity_map = build_review_scope_identity_map(payload, parent_manifest_path, approved_manifest)
    approved_ids = [str(value) for value in approved_manifest.get("approved_session_ids", [])]
    if len(identity_map) != len(payload.get("subgroups", [])):
        raise ApprovedSnapshotError("REVIEW_SCOPE_IDENTITY_INCOMPLETE")
    if len({identity_map[item]["review_scope_fingerprint"] for item in approved_ids}) != len(approved_ids):
        raise ApprovedSnapshotError("APPROVED_REVIEW_SCOPE_MAPPING_NOT_ONE_TO_ONE")
    if not approved:
        raise ApprovedSnapshotError("NO_APPROVED_SESSIONS")
    with _connect(config) as connection:
        with connection.cursor() as cursor:
            cursor.execute(SESSION_ROWS_SQL, (
                query_start, query_start,
                query_end, query_end,
            ))
            rows = cursor.fetchall()
    commands, exclusions, _ = _parse_commands(rows)
    used_command_ids: set[int] = set()
    events: list[ScheduleOpportunityEvent] = []
    expected_command_count = int(approved_manifest.get("approved_command_count") or 0)
    key = config.pseudonym_key.get_secret_value() if config.pseudonym_key else None
    for session in approved:
        subgroup_id = str(session.get("subgroup_id"))
        parent = str(session.get("parent_group"))
        entry = parent_entries.get(parent)
        if entry is None:
            raise ApprovedSnapshotError("APPROVED_SESSION_PARENT_SCOPE_MISSING")
        identity = identity_map[subgroup_id]
        session_for_match = dict(session)
        session_for_match.update(identity)
        matching = [
            command for command in commands
            if command.command_id not in used_command_ids
            and _command_matches(command, session_for_match, entry)
        ]
        expected = int(session.get("successful_direct_manual_command_count") or 0)
        reviewed_fingerprints = identity["reviewed_command_fingerprints"]
        if reviewed_fingerprints and len(set(reviewed_fingerprints)) != len(reviewed_fingerprints):
            raise ApprovedSnapshotError(
                "APPROVED_REVIEWED_COMMAND_FINGERPRINT_DUPLICATE",
                {"subgroup_id": subgroup_id},
            )
        if reviewed_fingerprints and len(reviewed_fingerprints) != expected:
            raise ApprovedSnapshotError(
                "APPROVED_REVIEWED_COMMAND_FINGERPRINT_COUNT_MISMATCH",
                {"subgroup_id": subgroup_id, "expected": expected, "observed": len(reviewed_fingerprints)},
            )
        if len(matching) != expected:
            code = (
                "APPROVED_REVIEWED_COMMAND_MISSING"
                if reviewed_fingerprints and len(matching) < expected
                else "APPROVED_SESSION_ROW_COUNT_MISMATCH"
            )
            raise ApprovedSnapshotError(
                code,
                {
                    "subgroup_id": subgroup_id,
                    "review_scope_fingerprint": identity["review_scope_fingerprint"],
                    "identity_quality": identity["identity_quality"],
                    "expected": expected,
                    "observed": len(matching),
                    "missing": max(expected - len(matching), 0),
                    "extra": max(len(matching) - expected, 0),
                },
            )
        expected_distribution = {
            str(action): int(count)
            for action, count in (session.get("action_value_distribution") or {}).items()
        }
        observed_distribution = dict(Counter(command.action_token for command in matching))
        if expected_distribution and observed_distribution != expected_distribution:
            raise ApprovedSnapshotError(
                "APPROVED_SESSION_ACTION_DISTRIBUTION_MISMATCH",
                {
                    "subgroup_id": subgroup_id,
                    "review_scope_fingerprint": identity["review_scope_fingerprint"],
                    "expected_actions": expected_distribution,
                    "observed_actions": observed_distribution,
                },
            )
        offline_environment = str(entry.get("approved_data_environment") or "UNKNOWN").upper()
        offline_source = str(entry.get("approved_physical_source") or "UNKNOWN").upper()
        if offline_environment not in {"DEVELOPMENT"} or offline_source not in {"SIMULATOR", "REAL_CONTROLLER"}:
            raise ApprovedSnapshotError("APPROVED_OFFLINE_SCOPE_CLASSIFICATION_INVALID")
        for command in matching:
            if command.data_environment not in {"UNKNOWN", offline_environment}:
                raise ApprovedSnapshotError("APPROVED_SCOPE_ENVIRONMENT_CONFLICT")
            if command.physical_source not in {"UNKNOWN", offline_source}:
                raise ApprovedSnapshotError("APPROVED_SCOPE_SOURCE_CONFLICT")
        used_command_ids.update(command.command_id for command in matching)
        events.extend(_event_from_command(command, key, offline_environment, offline_source)
                      for command in matching)
    if len(events) != expected_command_count:
        raise ApprovedSnapshotError(
            "APPROVED_COMMAND_COUNT_MISMATCH",
            {
                "expected": expected_command_count,
                "observed": len(events),
                "missing": max(expected_command_count - len(events), 0),
                "extra": max(len(events) - expected_command_count, 0),
            },
        )
    report = {
        "source_rows": len(rows),
        "approved_session_count": len(approved),
        "approved_command_count": len(events),
        "review_scope_identity_version": "owner-behavior-review-scope-v1",
        "approved_scope_identity_count": len({
            identity_map[item]["review_scope_fingerprint"] for item in approved_ids
        }),
        "legacy_metadata_scope_count": sum(
            identity_map[item]["identity_quality"] == "LEGACY_METADATA_SCOPE"
            for item in approved_ids
        ),
        "exact_command_membership_scope_count": sum(
            identity_map[item]["identity_quality"] == "EXACT_COMMAND_MEMBERSHIP"
            for item in approved_ids
        ),
        "expected_approved_command_count": expected_command_count,
        "excluded_parse_rows": dict(sorted(exclusions.items())),
        "operational_database_modified": False,
        "production_provenance_modified": False,
        "dataset_policy": APPROVAL_POLICY,
        "inner_membership_contract": "matches_reviewed_legacy_scope_v1",
        "diagnostic_and_extraction_membership_shared": True,
        "parent_manifest_time_bounds_used_for_inner_membership": False,
        "outer_query_window": outer_window,
    }
    return events, report


def _review_safe_scope_metadata(session: Mapping[str, Any], identity: Mapping[str, Any]) -> dict[str, Any]:
    """Return only non-sensitive fields suitable for a reconstruction audit."""
    return {
        "subgroup_id": str(session.get("subgroup_id")),
        "review_scope_fingerprint": identity.get("review_scope_fingerprint"),
        "identity_quality": identity.get("identity_quality"),
        "parent_group": str(session.get("parent_group") or ""),
        "device_type": str(session.get("device_type") or "UNKNOWN"),
        "device_name": str(session.get("device_name") or "Unnamed device"),
        "capability": str(session.get("capability") or "UNKNOWN"),
        "normalized_action_value_distribution": {
            str(action): int(count)
            for action, count in sorted((session.get("action_value_distribution") or {}).items())
        },
        "local_date": str(session.get("local_date") or ""),
        "local_start_time": str(session.get("local_start_time") or ""),
        "local_end_time": str(session.get("local_end_time") or ""),
        "expected": int(session.get("successful_direct_manual_command_count") or 0),
    }


def _legacy_nearby_diagnosis(
    session: Mapping[str, Any], entry: Mapping[str, Any], commands: list[_Command],
    *, window_seconds: float,
) -> tuple[str, dict[str, Any]]:
    """Classify bounded near-matches without admitting them to the snapshot."""
    try:
        zone = ZoneInfo(str(session["property_timezone"]))
        review_date = datetime.fromisoformat(str(session["local_date"])).date()
        start_time = _parse_local_time(str(session["local_start_time"]))
        local_target = datetime.combine(
            review_date,
            start_time,
            tzinfo=zone,
        )
        review_end_second = datetime.combine(
            review_date,
            _parse_local_time(str(session.get("local_end_time") or session["local_start_time"])),
            tzinfo=zone,
        )
        review_end = review_end_second + timedelta(seconds=1)
    except (KeyError, TypeError, ValueError):
        return "TIMEZONE_CONVERSION", {"candidate_count": 0}
    # Inspect both ends of the reviewed interval.  Looking only near the
    # start second would hide a tail row from a multi-command scope such as
    # C-91, which is precisely the boundary failure this audit must explain.
    nearby = [
        command for command in commands
        if (
            abs((command.local_datetime - local_target).total_seconds()) <= window_seconds
            or abs((command.local_datetime - review_end).total_seconds()) <= window_seconds
            or local_target <= command.local_datetime < review_end
        )
    ]
    same_scope = [
        command for command in nearby
        if command.property_id == int(entry.get("property_id", -1))
        and command.device_id == int(entry.get("device_id", -1))
        and command.controller_node_id == int(entry.get("controller_node_id", -1))
        and command.capability == str(entry.get("capability_code", "")).upper()
    ]
    expected_actions = {
        str(action) for action in (session.get("action_value_distribution") or {})
    }
    same_action = [command for command in same_scope if command.action_token in expected_actions]
    def inner_membership(command: _Command) -> bool:
        return matches_reviewed_legacy_scope(command, session, entry)

    safe_candidates = [
        {
            "device_type": command.device_type,
            "capability": command.capability,
            "action": command.action_token,
            "local_date": command.local_date.isoformat(),
            "local_time": command.local_datetime.strftime("%H:%M:%S"),
            "requested_at_utc": command.requested_at_utc.isoformat(),
            "outer_extraction_membership": "YES",
            "inner_reviewed_scope_membership": inner_membership(command),
        }
        for command in nearby
    ]
    detail = {
        "window_seconds": window_seconds,
        "review_local_start": local_target.strftime("%Y-%m-%dT%H:%M:%S"),
        "review_local_end": review_end_second.strftime("%Y-%m-%dT%H:%M:%S"),
        "review_local_end_exclusive": review_end.strftime("%Y-%m-%dT%H:%M:%S"),
        "review_utc_start": local_target.astimezone(timezone.utc).isoformat(),
        "review_utc_end": review_end_second.astimezone(timezone.utc).isoformat(),
        "review_utc_end_exclusive": review_end.astimezone(timezone.utc).isoformat(),
        "candidate_count": len(nearby),
        "same_scope_count": len(same_scope),
        "same_scope_same_action_count": len(same_action),
        "candidates": safe_candidates[:10],
    }
    if same_action:
        # A source row at the reviewed second with sub-second precision is a
        # bounded timestamp condition, not permission to accept a near match.
        if any(inner_membership(command) for command in same_action):
            return "SUBSECOND_BOUNDARY", detail
        return "INNER_SCOPE_BOUNDARY", detail
    if same_scope:
        return "ACTION_NORMALIZATION", detail
    if nearby and any(command.property_id != int(entry.get("property_id", -1)) for command in nearby):
        return "PROPERTY_SCOPE_MISMATCH", detail
    if nearby and any(command.device_id != int(entry.get("device_id", -1)) for command in nearby):
        return "DEVICE_SCOPE_MISMATCH", detail
    return "SOURCE_ROW_MISSING", detail


def _legacy_boundary_diagnostic(
    session: Mapping[str, Any], entry: Mapping[str, Any], commands: list[_Command],
    *, diagnostic_window_seconds: float,
) -> dict[str, Any]:
    """Describe a reviewed boundary without exposing operational identifiers.

    This is intentionally diagnostic only.  It never broadens the matcher or
    admits a row to a snapshot.  The effective outer query is already a
    bounded parent-scope superset, so a listed candidate was actually present
    in the rows returned by PostgreSQL.
    """
    category, detail = _legacy_nearby_diagnosis(
        session, entry, commands, window_seconds=diagnostic_window_seconds,
    )
    return {
        **detail,
        "diagnostic_category": category,
        "source_row_status": (
            "SOURCE_ROW_EXISTS_IN_OUTER_RESULT" if detail.get("same_scope_count") else
            "SOURCE_ROW_NOT_FOUND_IN_EFFECTIVE_OUTER_RESULT"
        ),
        "exact_rejection_condition": (
            "NONE — reviewed scope membership confirmed"
            if any(item.get("inner_reviewed_scope_membership") for item in detail.get("candidates", []))
            else category
        ),
    }


_FINAL_SIX_SCOPE_IDS = ("A-59", "B-69", "C-91", "C-92", "C-93", "D-70")
_SOURCE_AUDIT_WINDOWS_SECONDS = (2, 30, 300)


def _review_utc_interval(session: Mapping[str, Any]) -> tuple[datetime, datetime]:
    """Derive the reviewed local-second interval in UTC, without guessing."""
    try:
        zone = ZoneInfo(str(session["property_timezone"]))
        review_date = datetime.fromisoformat(str(session["local_date"])).date()
        start = datetime.combine(review_date, _parse_local_time(str(session["local_start_time"])), tzinfo=zone)
        end_second = datetime.combine(
            review_date,
            _parse_local_time(str(session.get("local_end_time") or session["local_start_time"])),
            tzinfo=zone,
        )
    except (KeyError, TypeError, ValueError) as error:
        raise ApprovedSnapshotError("REVIEW_INTERVAL_NOT_RECONSTRUCTIBLE") from error
    return start.astimezone(timezone.utc), (end_second + timedelta(seconds=1)).astimezone(timezone.utc)


def _safe_host_fingerprint(config: PipelineConfig) -> str | None:
    """Return a non-reversible host fingerprint without exposing a DSN."""
    host = (config.database_host or "").strip()
    if not host and config.database_url:
        try:
            host = urlsplit(config.database_url.get_secret_value()).hostname or ""
        except ValueError:
            host = ""
    if not host:
        return None
    return hashlib.sha256(host.encode("utf-8")).hexdigest()[:16]


def _raw_source_record(row: Any) -> dict[str, Any]:
    """Convert a raw audit tuple to an in-memory, non-secret record."""
    (command_id, device_id, controller_node_id, property_id, room_id, device_type,
     device_name, capability, parameters, requested_at, status, requested_by_user_id,
     scene_execution_id, request_id, data_environment, physical_source, property_timezone,
     allowed_values_json, min_value, max_value, controller_type,
     controller_physical_source) = row
    requested_utc: datetime | None = None
    if isinstance(requested_at, datetime) and requested_at.tzinfo is not None:
        requested_utc = requested_at.astimezone(timezone.utc)
    normalized_action: str | None = None
    normalized_value: str | None = None
    normalization_reason: str | None = None
    try:
        normalized_action, normalized_value = normalize_action(
            str(capability or ""), parameters,
            {"allowed_values_json": allowed_values_json, "min_value": min_value, "max_value": max_value},
        )
        if normalized_action is None:
            normalization_reason = str(normalized_value)
            normalized_value = None
    except (TypeError, ValueError, KeyError):
        normalization_reason = "INVALID_PARAMETER"
        normalized_action = None
        normalized_value = None
    return {
        "command_id": int(command_id) if command_id is not None else None,
        "device_id": int(device_id) if device_id is not None else None,
        "controller_node_id": int(controller_node_id) if controller_node_id is not None else None,
        "property_id": int(property_id) if property_id is not None else None,
        "room_id": int(room_id) if room_id is not None else None,
        "device_type": str(device_type or "UNKNOWN"),
        "capability": str(capability or "").upper(),
        "requested_at_utc": requested_utc,
        "status": str(status or "UNKNOWN").upper(),
        "requested_by_owner": requested_by_user_id is not None,
        "scene_lineage": scene_execution_id is not None,
        "data_environment": str(data_environment or "UNKNOWN").upper(),
        "physical_source": str(physical_source or "UNKNOWN").upper(),
        "controller_type": str(controller_type) if controller_type is not None else None,
        "controller_physical_source": str(controller_physical_source or "UNKNOWN").upper(),
        "property_timezone": str(property_timezone) if property_timezone else None,
        "normalized_action": normalized_action,
        "normalized_value": normalized_value,
        "normalization_reason": normalization_reason,
    }


def _source_row_scope_match(row: Mapping[str, Any], entry: Mapping[str, Any]) -> bool:
    return (
        row.get("property_id") == int(entry.get("property_id", -1))
        and row.get("device_id") == int(entry.get("device_id", -1))
        and row.get("controller_node_id") == int(entry.get("controller_node_id", -1))
        and row.get("capability") == str(entry.get("capability_code", "")).upper()
    )


def _source_row_action_token(row: Mapping[str, Any]) -> str | None:
    action = row.get("normalized_action")
    if not action:
        return None
    value = row.get("normalized_value")
    return f"{action}={value}" if value is not None else str(action)


def _source_row_candidate_view(
    row: Mapping[str, Any], expected: Mapping[str, Any],
    *, delta_seconds: float,
) -> dict[str, Any]:
    requested = row.get("requested_at_utc")
    expected_property = int(expected.get("property_id", -1))
    expected_device = int(expected.get("device_id", -1))
    expected_controller = int(expected.get("controller_node_id", -1))
    return {
        "requested_at_utc": requested.isoformat() if isinstance(requested, datetime) else None,
        "delta_seconds": round(delta_seconds, 6),
        "property_id_pseudo": pseudonym("property", expected_property),
        "device_id_pseudo": pseudonym("device", expected_device),
        "candidate_property_match": row.get("property_id") == expected_property,
        "candidate_device_match": row.get("device_id") == expected_device,
        "candidate_controller_match": row.get("controller_node_id") == expected_controller,
        "capability": row.get("capability"),
        "device_type": row.get("device_type"),
        "status": row.get("status"),
        "normalized_action": row.get("normalized_action"),
        "normalized_value": row.get("normalized_value"),
        "normalization_reason": row.get("normalization_reason"),
        "scene_lineage_present": bool(row.get("scene_lineage")),
        "requested_by_owner_present": bool(row.get("requested_by_owner")),
        "data_environment": row.get("data_environment"),
        "physical_source": row.get("physical_source"),
        "controller_type": row.get("controller_type"),
        "controller_physical_source": row.get("controller_physical_source"),
    }


def audit_final_six_source_rows(
    config: PipelineConfig,
    payload: Mapping[str, Any],
    parent_manifest_path: Path,
    approved_manifest: Mapping[str, Any],
) -> dict[str, Any]:
    """Audit raw source-row existence for the six unresolved legacy scopes.

    This deliberately reads the raw source table before any successful/manual
    filtering.  It does not invoke the approved matcher and never writes a
    snapshot, manifest, or operational row.
    """
    parent_entries = _entry_by_parent(parent_manifest_path, payload)
    identity_map = build_review_scope_identity_map(payload, parent_manifest_path, approved_manifest)
    sessions = {
        str(item.get("subgroup_id")): item
        for item in payload.get("subgroups", [])
        if isinstance(item, Mapping) and item.get("subgroup_id") is not None
    }
    approved_ids = {str(value) for value in approved_manifest.get("approved_session_ids", [])}
    key = config.pseudonym_key.get_secret_value() if config.pseudonym_key else None
    review_metadata: dict[str, Any] = {}
    intervals: dict[str, tuple[datetime, datetime]] = {}
    for subgroup_id in _FINAL_SIX_SCOPE_IDS:
        session = sessions.get(subgroup_id)
        identity = identity_map.get(subgroup_id)
        parent = str(session.get("parent_group") or "") if session else ""
        entry = parent_entries.get(parent)
        proven = bool(session and identity and subgroup_id in approved_ids and identity.get("review_scope_fingerprint"))
        item: dict[str, Any] = {
            "subgroup_id": subgroup_id,
            "review_existence": "REVIEW_EXISTENCE_PROVEN" if proven else "REVIEW_EXISTENCE_NOT_PROVABLE",
            "review_scope_fingerprint": identity.get("review_scope_fingerprint") if identity else None,
            "parent_group": parent or None,
        }
        if session and entry:
            try:
                start, end = _review_utc_interval(session)
                intervals[subgroup_id] = (start, end)
                item.update({
                    "device_type": session.get("device_type"),
                    "capability": session.get("capability"),
                    "normalized_action_value_distribution": dict(session.get("action_value_distribution") or {}),
                    "expected_command_count": int(session.get("successful_direct_manual_command_count") or 0),
                    "local_date": str(session.get("local_date")),
                    "local_start_time": str(session.get("local_start_time")),
                    "local_end_time": str(session.get("local_end_time")),
                    "review_utc_start": start.isoformat(),
                    "review_utc_end_exclusive": end.isoformat(),
                    "property_id_pseudo": pseudonym("property", int(entry["property_id"]), key),
                    "device_id_pseudo": pseudonym("device", int(entry["device_id"]), key),
                    "identity_quality": identity.get("identity_quality") if identity else None,
                })
            except (ApprovedSnapshotError, KeyError, TypeError, ValueError):
                item["review_interval_error"] = "REVIEW_INTERVAL_NOT_RECONSTRUCTIBLE"
        review_metadata[subgroup_id] = item

    with _connect(config) as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT current_database(), current_schema()")
            database_name, schema_name = cursor.fetchone()
            cursor.execute("SELECT COUNT(*), MIN(requested_at), MAX(requested_at) FROM device_commands")
            total_rows, earliest, latest = cursor.fetchone()
            cursor.execute("SELECT to_regclass(%s)", ("public.flyway_schema_history",))
            flyway_table = cursor.fetchone()[0]
            flyway_version = "NOT_OBSERVED"
            if flyway_table:
                cursor.execute(
                    "SELECT version FROM flyway_schema_history "
                    "WHERE success = true ORDER BY installed_rank DESC LIMIT 1"
                )
                flyway_row = cursor.fetchone()
                flyway_version = str(flyway_row[0]) if flyway_row and flyway_row[0] is not None else "NOT_OBSERVED"
            cursor.execute("SHOW default_transaction_read_only")
            default_read_only = str(cursor.fetchone()[0]).lower() == "on"
            cursor.execute("SHOW transaction_read_only")
            transaction_read_only = str(cursor.fetchone()[0]).lower() == "on"
            cursor.execute(SOURCE_ROW_AUDIT_SQL)
            raw_rows = cursor.fetchall()

    rows = [_raw_source_record(row) for row in raw_rows]
    output: dict[str, Any] = {
        "audit_mode": "READ_ONLY_FINAL_SIX_SOURCE_ROW_EXISTENCE",
        "datasource_identity": {
            "database": str(database_name),
            "schema": str(schema_name),
            "flyway_version": flyway_version,
            "host_fingerprint": _safe_host_fingerprint(config),
            "device_commands_count": int(total_rows),
            "earliest_requested_at": earliest.isoformat() if earliest else None,
            "latest_requested_at": latest.isoformat() if latest else None,
            "read_only": bool(default_read_only and transaction_read_only),
        },
        "same_datasource_as_review_source": "DATASOURCE_IDENTITY_NOT_PROVABLE",
        "review_metadata": review_metadata,
        "window_seconds": list(_SOURCE_AUDIT_WINDOWS_SECONDS),
        "scopes": {},
        "review_artifact_can_serve_as_immutable_offline_source": False,
        "review_artifact_offline_source_reason": "LEGACY_ARTIFACT_HAS_NO_EVENT_LEVEL_UTC_OR_COMMAND_FINGERPRINTS",
        "operational_database_modified": False,
        "production_provenance_modified": False,
    }
    exact_found = filtered_found = absent = 0
    for subgroup_id in _FINAL_SIX_SCOPE_IDS:
        session = sessions.get(subgroup_id)
        identity = identity_map.get(subgroup_id)
        parent = str(session.get("parent_group") or "") if session else ""
        entry = parent_entries.get(parent)
        interval = intervals.get(subgroup_id)
        if not session or not entry or not interval:
            output["scopes"][subgroup_id] = {
                "live_row_exists": "NOT_OBSERVABLE",
                "verdict": "SOURCE_ROW_ABSENCE_CAUSE_UNKNOWN",
            }
            absent += 1
            continue
        start, end = interval
        max_window = max(_SOURCE_AUDIT_WINDOWS_SECONDS)
        nearby = [
            row for row in rows
            if isinstance(row.get("requested_at_utc"), datetime)
            and start - timedelta(seconds=max_window) <= row["requested_at_utc"] < end + timedelta(seconds=max_window)
        ]
        scope_candidates = [row for row in nearby if _source_row_scope_match(row, entry)]
        expected_actions = {str(action) for action in (session.get("action_value_distribution") or {})}
        exact_interval = [row for row in scope_candidates if start <= row["requested_at_utc"] < end]
        exact_action = [row for row in exact_interval if _source_row_action_token(row) in expected_actions]
        candidate_views = []
        for row in sorted(nearby, key=lambda item: item["requested_at_utc"]):
            requested = row["requested_at_utc"]
            delta = 0.0 if start <= requested < end else min(
                abs((requested - start).total_seconds()), abs((requested - end).total_seconds())
            )
            candidate_views.append(_source_row_candidate_view(row, entry, delta_seconds=delta))
        window_counts = []
        for window in _SOURCE_AUDIT_WINDOWS_SECONDS:
            lower = start - timedelta(seconds=window)
            upper = end + timedelta(seconds=window)
            window_rows = [row for row in rows if isinstance(row.get("requested_at_utc"), datetime)
                           and lower <= row["requested_at_utc"] < upper]
            window_counts.append({
                "window_seconds": window,
                "broad_candidate_count": len(window_rows),
                "scope_candidate_count": sum(_source_row_scope_match(row, entry) for row in window_rows),
            })
        verdict = "SOURCE_ROW_ABSENCE_CAUSE_UNKNOWN"
        blocking = "SOURCE_ROW_ABSENCE_CAUSE_UNKNOWN"
        if exact_action and len(exact_action) >= int(session.get("successful_direct_manual_command_count") or 0):
            verdict = "SOURCE_ROW_EXISTS_EXACT"
            blocking = "NONE"
            exact_found += 1
        elif nearby:
            nearest = min(nearby, key=lambda row: min(
                abs((row["requested_at_utc"] - start).total_seconds()),
                abs((row["requested_at_utc"] - end).total_seconds()),
            ))
            if not _source_row_scope_match(nearest, entry):
                if nearest.get("property_id") != int(entry["property_id"]):
                    verdict = "SOURCE_ROW_EXISTS_PROPERTY_SCOPE_CHANGED"
                elif nearest.get("device_id") != int(entry["device_id"]):
                    verdict = "SOURCE_ROW_EXISTS_DEVICE_SCOPE_CHANGED"
                else:
                    verdict = "SOURCE_ROW_EXISTS_OTHER_FILTERED"
            elif not start <= nearest["requested_at_utc"] < end:
                verdict = "SOURCE_ROW_EXISTS_TIMESTAMP_SHIFT"
            elif nearest.get("scene_lineage") or not nearest.get("requested_by_owner"):
                verdict = "SOURCE_ROW_EXISTS_LINEAGE_FILTERED"
            elif nearest.get("status") != "SUCCESS":
                verdict = "SOURCE_ROW_EXISTS_STATUS_FILTERED"
            elif _source_row_action_token(nearest) not in expected_actions:
                verdict = "SOURCE_ROW_EXISTS_ACTION_CHANGED"
            else:
                verdict = "SOURCE_ROW_EXISTS_OTHER_FILTERED"
            blocking = verdict
            filtered_found += 1
        else:
            absent += 1
        output["scopes"][subgroup_id] = {
            **review_metadata[subgroup_id],
            "live_row_exists": "YES" if nearby else "NO",
            "candidate_counts": window_counts,
            "nearest_candidate_delta_seconds": (
                min(view["delta_seconds"] for view in candidate_views) if candidate_views else None
            ),
            "candidates": candidate_views[:20],
            "blocking_condition": blocking,
            "verdict": verdict,
        }
    output["live_exact_rows_found"] = exact_found
    output["rows_found_but_filtered"] = filtered_found
    output["rows_genuinely_absent"] = 0
    output["absence_cause"] = "SOURCE_ROW_ABSENCE_CAUSE_UNKNOWN" if absent else "NOT_APPLICABLE"
    output["review_existence_proven"] = sum(
        item.get("review_existence") == "REVIEW_EXISTENCE_PROVEN"
        for item in review_metadata.values()
    )
    return output


def audit_approved_legacy_scopes(
    config: PipelineConfig, payload: Mapping[str, Any],
    parent_manifest_path: Path, approved_manifest: Mapping[str, Any],
    *, diagnostic_window_seconds: float = 2.0,
) -> dict[str, Any]:
    """Audit every approved legacy scope in one SELECT-only pass.

    Unlike snapshot extraction this function never raises on the first
    mismatch and never writes a Parquet artifact.  It records every bounded
    mismatch so a missing A-59 row cannot hide later failures.
    """
    if diagnostic_window_seconds <= 0 or diagnostic_window_seconds > 10:
        raise ValueError("diagnostic_window_seconds must be between 0 and 10")
    approved = approved_sessions_from_manifest(payload, approved_manifest)
    parent_entries = _entry_by_parent(parent_manifest_path, payload)
    query_start, query_end, outer_window = _approved_outer_query_window(
        config, payload, approved_manifest,
    )
    identity_map = build_review_scope_identity_map(payload, parent_manifest_path, approved_manifest)
    approved_ids = [str(value) for value in approved_manifest.get("approved_session_ids", [])]
    with _connect(config) as connection:
        with connection.cursor() as cursor:
            cursor.execute(SESSION_ROWS_SQL, (
                query_start, query_start,
                query_end, query_end,
            ))
            rows = cursor.fetchall()
    commands, exclusions, _ = _parse_commands(rows)
    candidate_map: dict[str, list[_Command]] = {}
    session_map: dict[str, Mapping[str, Any]] = {}
    entry_map: dict[str, Mapping[str, Any]] = {}
    for session in approved:
        subgroup_id = str(session.get("subgroup_id"))
        identity = identity_map[subgroup_id]
        parent = str(session.get("parent_group") or "")
        entry = parent_entries.get(parent)
        if entry is None:
            raise ApprovedSnapshotError("APPROVED_SESSION_PARENT_SCOPE_MISSING")
        session_for_match = dict(session)
        session_for_match.update(identity)
        candidate_map[subgroup_id] = [
            command for command in commands
            if _command_matches(command, session_for_match, entry)
        ]
        session_map[subgroup_id] = session
        entry_map[subgroup_id] = entry

    # Keep an explicit trace for the six known tail scopes. This is
    # diagnostic only: final membership still comes exclusively from the
    # immutable reviewed-scope matcher below.
    boundary_scope_ids = ("A-59", "B-69", "C-91", "C-92", "C-93", "D-70")
    boundary_diagnostics = {
        subgroup_id: _legacy_boundary_diagnostic(
            session_map[subgroup_id], entry_map[subgroup_id], commands,
            diagnostic_window_seconds=diagnostic_window_seconds,
        )
        for subgroup_id in boundary_scope_ids
        if subgroup_id in session_map
    }

    command_to_scopes: dict[int, list[str]] = {}
    for subgroup_id, matching in candidate_map.items():
        for command in matching:
            command_to_scopes.setdefault(command.command_id, []).append(subgroup_id)

    counts = Counter({"MATCH": 0, "MISSING": 0, "EXTRA": 0, "AMBIGUOUS": 0})
    failures: list[dict[str, Any]] = []
    failure_groups: dict[str, list[str]] = {}
    exact_reconstructed = 0
    for subgroup_id in approved_ids:
        session = session_map[subgroup_id]
        identity = identity_map[subgroup_id]
        entry = entry_map[subgroup_id]
        matching = candidate_map[subgroup_id]
        expected = int(session.get("successful_direct_manual_command_count") or 0)
        observed = len(matching)
        expected_distribution = {
            str(action): int(count)
            for action, count in (session.get("action_value_distribution") or {}).items()
        }
        observed_distribution = dict(Counter(command.action_token for command in matching))
        overlap = any(len(command_to_scopes.get(command.command_id, [])) > 1 for command in matching)
        diagnosis: dict[str, Any] | None = None
        if overlap or (observed == expected and observed_distribution != expected_distribution):
            status = "AMBIGUOUS"
            category = "DUPLICATE_SCOPE_MAPPING" if overlap else "ACTION_NORMALIZATION"
        elif observed < expected:
            status = "MISSING"
            category, diagnosis = _legacy_nearby_diagnosis(
                session, entry, commands, window_seconds=diagnostic_window_seconds,
            )
        elif observed > expected:
            status = "EXTRA"
            category = "EXTRA_CANDIDATE"
        else:
            status = "MATCH"
            category = "MATCH"
            exact_reconstructed += observed
        counts[status] += 1
        if status != "MATCH":
            if diagnosis is None:
                diagnosis = {"candidate_count": 0}
            detail = {
                **_review_safe_scope_metadata(session, identity),
                "status": status,
                "root_cause": category,
                "observed": observed,
                "missing": max(expected - observed, 0),
                "extra": max(observed - expected, 0),
                "diagnosis": diagnosis,
            }
            failures.append(detail)
            failure_groups.setdefault(category, []).append(subgroup_id)
    unresolved_scopes = [
        {
            "subgroup_id": item["subgroup_id"],
            "status": item["status"],
            "root_cause": item["root_cause"],
            "review_scope_fingerprint": item["review_scope_fingerprint"],
        }
        for item in failures
    ]
    a59 = next((item for item in failures if item["subgroup_id"] == "A-59"), None)
    readiness = (
        "LEGACY_SCOPE_FULLY_RECONSTRUCTIBLE"
        if not failures and exact_reconstructed == int(approved_manifest.get("approved_command_count") or 0)
        else "LEGACY_SCOPE_PARTIALLY_RECONSTRUCTIBLE"
    )
    return {
        "audit_mode": "READ_ONLY_APPROVED_LEGACY_SCOPE_RECONSTRUCTION",
        "approved_scopes_audited": len(approved),
        "expected_commands": int(approved_manifest.get("approved_command_count") or 0),
        "exact_reconstructed_commands": exact_reconstructed,
        "match_scopes": counts["MATCH"],
        "missing_scopes": counts["MISSING"],
        "extra_scopes": counts["EXTRA"],
        "ambiguous_scopes": counts["AMBIGUOUS"],
        "failures": failures,
        "unresolved_scopes": unresolved_scopes,
        "failure_groups": {
            category: {"count": len(ids), "subgroup_ids": sorted(ids)}
            for category, ids in sorted(failure_groups.items())
        },
        "a59_diagnostic": a59,
        "boundary_diagnostics": boundary_diagnostics,
        "boundary_layer_affected": (
            "OUTER_EXTRACTION" if any(
                item.get("diagnostic_category") == "SUBSECOND_BOUNDARY"
                and item.get("source_row_status") == "SOURCE_ROW_NOT_FOUND_IN_EFFECTIVE_OUTER_RESULT"
                for item in boundary_diagnostics.values()
            ) else "NONE_AFTER_PRECISION_AWARE_OUTER_WINDOW"
        ),
        "boundary_repair_layer": "OUTER_EXTRACTION",
        "timestamp_semantics": {
            "source_column": "device_commands.requested_at",
            "segmentation_and_reconstruction_column_match": True,
            "utc_to_property_timezone": True,
            "legacy_second_boundary": "[second, second + 1s)",
            "dst_semantics": "IANA property timezone",
        },
        "legacy_review_metadata_hydrated": bool(payload.get("legacy_review_metadata_hydrated")),
        "legacy_review_metadata_adapter": "legacy_review_metadata_hydration_v1",
        "normalization_contract": "LEGACY_AND_CURRENT_NORMALIZATION_IDENTICAL",
        "timezone_contract": "TIMEZONE_CONTRACT_IDENTICAL",
        "legacy_action_adapter": "NOT_REQUIRED",
        "legacy_timezone_adapter": "NOT_REQUIRED",
        "legacy_metadata_reconstructibility": readiness,
        "inner_membership_contract": "matches_reviewed_legacy_scope_v1",
        "diagnostic_and_extraction_membership_shared": True,
        "parent_manifest_time_bounds_used_for_inner_membership": False,
        "excluded_parse_rows": dict(sorted(exclusions.items())),
        "operational_database_modified": False,
        "production_provenance_modified": False,
        "snapshot_created": False,
        "outer_query_window": outer_window,
    }


def write_approved_snapshot(events: list[ScheduleOpportunityEvent], output_path: Path,
                            metadata_path: Path, *, manifest_path: Path,
                            source_classification_path: Path,
                            report: Mapping[str, Any]) -> dict[str, Any]:
    """Write a fixed, privacy-safe approved snapshot and metadata sidecar."""
    if output_path.exists() or metadata_path.exists():
        raise FileExistsError("approved snapshot artifacts already exist")
    try:
        import pyarrow.parquet as pq
    except ImportError as error:  # pragma: no cover
        raise RuntimeError("pyarrow is required to write approved snapshots") from error
    from casahost_ml.snapshots.parquet import _canonical_rows, canonical_arrow_table

    if not events:
        raise ApprovedSnapshotError("APPROVED_SNAPSHOT_EMPTY")
    expected_count = report.get("expected_approved_command_count")
    if expected_count is not None and len(events) != int(expected_count):
        raise ApprovedSnapshotError(
            "APPROVED_SNAPSHOT_COUNT_MISMATCH",
            {
                "expected": int(expected_count),
                "observed": len(events),
                "missing": max(int(expected_count) - len(events), 0),
                "extra": max(len(events) - int(expected_count), 0),
            },
        )
    table = canonical_arrow_table(events, stage="APPROVED_SNAPSHOT_SCHEMA_CAST")
    content_hash = hashlib.sha256(_canonical_rows(events)).hexdigest()
    metadata: dict[str, Any] = {
        "dataset_version": "owner_behavior_validation_v1",
        "schema_version": "schedule_opportunity_events_schema_v1",
        "dataset_label": ["NON_PRODUCTION", "OWNER_ATTESTED", "OFFLINE_RESEARCH_ONLY"],
        "policy": APPROVAL_POLICY,
        "source_classification_artifact": str(source_classification_path),
        "source_artifact_checksum": _source_checksum(source_classification_path),
        "manifest_path": str(manifest_path),
        "manifest_checksum": _source_checksum(manifest_path),
        "row_count": len(events),
        "event_count": len(events),
        "distinct_local_dates": len({event.local_date.isoformat() for event in events}),
        "distinct_devices": len({event.device_id_pseudo for event in events}),
        "distinct_capabilities_actions": len({
            (event.capability, event.normalized_action, event.normalized_value)
            for event in events
        }),
        "earliest_event": min(event.requested_at_utc.isoformat() for event in events),
        "latest_event": max(event.requested_at_utc.isoformat() for event in events),
        "content_sha256": content_hash,
        "operational_database_modified": False,
        "production_provenance_modified": False,
        **dict(report),
    }
    encoded = {key.encode(): json.dumps(value, sort_keys=True).encode()
               for key, value in metadata.items()}
    table = table.replace_schema_metadata(encoded)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    metadata_path.parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(table, output_path, compression="zstd", use_dictionary=True)
    metadata_path.write_text(json.dumps(metadata, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return metadata
