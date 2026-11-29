from __future__ import annotations

"""Incremental, owner-attested behavior intake for the M10 research loop.

This module deliberately keeps the operational database read-only.  New rows
are discovered after the last represented event, turned into privacy-safe
review artifacts, and admitted to a new immutable manifest only after an
explicit APPROVE/REJECT/EXCLUDE decision.
"""

import hashlib
import json
import os
import tempfile
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable, Mapping

from casahost_ml.baseline.routine import BaselineConfig
from casahost_ml.config import PipelineConfig
from casahost_ml.evaluation.owner_behavior_closure import evaluate_per_property
from casahost_ml.extraction.owner_behavior_approval_pipeline import (
    _Command,
    _connect,
    _event_from_command,
    _parse_commands,
)
from casahost_ml.extraction.owner_behavior_sessions import (
    _build_session,
    _split_group,
    derive_session_gap_rule,
    session_rows_sql,
)
from casahost_ml.extraction.postgres import ReadOnlyQueryError
from casahost_ml.extraction.owner_behavior_timing import classify_timing_session
from casahost_ml.extraction.pseudonymize import pseudonym
from casahost_ml.extraction.review_identity import command_fingerprint
from casahost_ml.snapshots.parquet import (
    _canonical_rows,
    canonical_arrow_table,
    cast_arrow_table_to_canonical,
    read_snapshot,
    read_snapshot_metadata,
)


INCREMENTAL_POLICY = "OWNER_ATTESTED_OFFLINE_RESEARCH_ONLY"
DECISIONS = {"APPROVE", "REJECT", "EXCLUDE"}


def merge_snapshot_events(
    previous_events: list[Any], new_events: list[Any],
) -> tuple[list[Any], int]:
    """Merge immutable history and approved additions by stable event identity."""
    previous_ids = [str(event.dataset_event_id) for event in previous_events]
    new_ids = [str(event.dataset_event_id) for event in new_events]
    if len(set(previous_ids)) != len(previous_ids):
        raise ValueError("SNAPSHOT_EXISTING_DUPLICATE_EVENT")
    if len(set(new_ids)) != len(new_ids):
        raise ValueError("INCREMENTAL_DUPLICATE_EVENT")
    overlap = sorted(set(previous_ids).intersection(new_ids))
    if overlap:
        raise ValueError("INCREMENTAL_EVENT_DUPLICATE")
    merged = previous_events + new_events
    return merged, len(new_events)


def _checksum(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _canonical_json(value: Mapping[str, Any]) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")


def _parse_utc(value: Any) -> datetime | None:
    if value is None:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        return None
    return parsed.astimezone(timezone.utc)


@dataclass(frozen=True)
class IncrementalBoundary:
    latest_event_utc: datetime
    query_start_utc: datetime
    overlap_seconds: int
    source_artifacts: tuple[str, ...]

    def as_dict(self) -> dict[str, Any]:
        return {
            "latest_event_utc": self.latest_event_utc.isoformat().replace("+00:00", "Z"),
            "query_start_utc": self.query_start_utc.isoformat().replace("+00:00", "Z"),
            "overlap_seconds": self.overlap_seconds,
            "source_artifacts": list(self.source_artifacts),
            "strict_new_event_predicate": "requested_at_utc > latest_event_utc",
        }


def _latest_from_json(path: Path) -> list[datetime]:
    if not path.exists():
        return []
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    values: list[datetime] = []
    if isinstance(payload, Mapping):
        for key in ("latest_event", "latest_event_utc", "effective_end", "to_utc"):
            value = _parse_utc(payload.get(key))
            if value:
                values.append(value)
        outer = payload.get("outer_query_window")
        if isinstance(outer, Mapping):
            value = _parse_utc(outer.get("effective_end"))
            if value:
                values.append(value)
        entries = payload.get("entries")
        if isinstance(entries, list):
            for entry in entries:
                if isinstance(entry, Mapping):
                    value = _parse_utc(entry.get("to_utc"))
                    if value:
                        values.append(value)
        subgroups = payload.get("subgroups")
        if isinstance(subgroups, list):
            for session in subgroups:
                if isinstance(session, Mapping):
                    for key in ("latest_event_utc", "to_utc"):
                        value = _parse_utc(session.get(key))
                        if value:
                            values.append(value)
    return values


def derive_incremental_boundary(
    snapshot_metadata_path: Path,
    *review_artifact_paths: Path,
    overlap_seconds: int = 0,
) -> IncrementalBoundary:
    """Derive a deterministic boundary from immutable prior artifacts.

    The frozen snapshot's latest event is the primary boundary.  Review and
    parent artifacts can only move it forward; they never move it backward.
    The strict ``>`` predicate prevents a boundary row from being duplicated.
    """
    if overlap_seconds < 0 or overlap_seconds > 900:
        raise ValueError("overlap_seconds must be between 0 and 900")
    candidates = _latest_from_json(snapshot_metadata_path)
    for path in review_artifact_paths:
        candidates.extend(_latest_from_json(path))
    if not candidates:
        raise ValueError("INCREMENTAL_BOUNDARY_NOT_OBSERVED")
    latest = max(candidates)
    query_start = latest - timedelta(seconds=overlap_seconds)
    return IncrementalBoundary(
        latest_event_utc=latest,
        query_start_utc=query_start,
        overlap_seconds=overlap_seconds,
        source_artifacts=(str(snapshot_metadata_path), *(str(path) for path in review_artifact_paths)),
    )


def collect_reviewed_command_fingerprints(*paths: Path) -> set[str]:
    """Collect only stable command fingerprints from prior artifacts."""
    result: set[str] = set()
    for path in paths:
        if not path.exists():
            continue
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue

        def visit(value: Any) -> None:
            if isinstance(value, Mapping):
                fingerprints = value.get("reviewed_command_fingerprints")
                if isinstance(fingerprints, list):
                    result.update(str(item) for item in fingerprints if item)
                for child in value.values():
                    visit(child)
            elif isinstance(value, list):
                for child in value:
                    visit(child)

        visit(payload)
    return result


def filter_new_commands(
    commands: Iterable[_Command],
    boundary: IncrementalBoundary,
    prior_fingerprints: set[str] | None = None,
) -> list[_Command]:
    """Apply strict temporal and stable-identity deduplication."""
    seen = set(prior_fingerprints or set())
    selected: dict[str, _Command] = {}
    for command in commands:
        if command.requested_at_utc <= boundary.latest_event_utc:
            continue
        fingerprint = command_fingerprint(command)
        if fingerprint in seen or fingerprint in selected:
            continue
        selected[fingerprint] = command
    return sorted(selected.values(), key=lambda item: (item.requested_at_utc, item.command_id))


def _incremental_query(config: PipelineConfig, boundary: IncrementalBoundary) -> tuple[list[_Command], dict[str, int], int]:
    with _connect(config) as connection:
        with connection.cursor() as cursor:
            query_identifier = "owner_behavior.incremental_session_rows"
            try:
                cursor.execute(session_rows_sql(cursor), (
                    boundary.query_start_utc, boundary.query_start_utc,
                    config.observation_end, config.observation_end,
                ))
                rows = cursor.fetchall()
            except Exception as error:
                raise ReadOnlyQueryError(
                    error,
                    query_stage="incremental_owner_behavior_extraction",
                    query_identifier=query_identifier,
                ) from error
    return _parse_commands(rows)


def discover_incremental_sessions(
    config: PipelineConfig,
    boundary: IncrementalBoundary,
    *,
    prior_fingerprints: set[str] | None = None,
    parent_group_limit: int = 4,
    max_sessions: int | None = None,
) -> tuple[list[Any], dict[str, Any]]:
    """Read only the deterministic overlap and emit genuinely new sessions."""
    commands, exclusions, direct_candidates = _incremental_query(config, boundary)
    new_commands = filter_new_commands(commands, boundary, prior_fingerprints)
    grouped: dict[tuple[int, int, int, str], list[_Command]] = {}
    for command in new_commands:
        grouped.setdefault(command.scope_key, []).append(command)
    ordered = sorted(grouped.items(), key=lambda item: (-len(item[1]), item[0]))[:parent_group_limit]
    rule = derive_session_gap_rule([command for _, group in ordered for command in group])
    key = config.pseudonym_key.get_secret_value() if config.pseudonym_key else None
    sessions: list[Any] = []
    for index, (scope, group) in enumerate(ordered):
        group = sorted(group, key=lambda item: (item.local_datetime, item.command_id))
        property_id, device_id, controller_node_id, capability = scope
        parent_id = pseudonym("review-group", f"{property_id}|{device_id}|{controller_node_id}|{capability}", key)
        parent = chr(ord("A") + index)
        for session_index, segment in enumerate(_split_group(group, rule.threshold_seconds), start=1):
            sessions.append(_build_session(segment, parent, parent_id, session_index))
    sessions.sort(key=lambda item: (item.parent_group, item.local_date, item.local_start_time, item.review_scope_fingerprint))
    if max_sessions is not None:
        if max_sessions < 1:
            raise ValueError("max_sessions must be positive")
        sessions = sessions[:max_sessions]
    report = {
        "review_mode": "OWNER_BEHAVIOR_INCREMENTAL_SESSION_REVIEW",
        "policy": INCREMENTAL_POLICY,
        "incremental_boundary": boundary.as_dict(),
        "raw_rows_in_overlap": len(commands),
        "new_eligible_commands": len(new_commands),
        "direct_manual_lineage_candidates": direct_candidates,
        "excluded_rows": int(sum(exclusions.values())),
        "exclusion_counts": dict(sorted(exclusions.items())),
        "subgroup_count": len(sessions),
        "approval_required": True,
        "owner_decision_values": ["APPROVE", "REJECT", "EXCLUDE"],
        "manifest_status": "PENDING_REVIEW",
        "operational_database_modified": False,
        "production_provenance_modified": False,
    }
    return sessions, report


def build_incremental_review_artifact(
    sessions: Iterable[Any], report: Mapping[str, Any], *,
    version: int, predecessor_path: Path | None = None,
    source_checksum: str | None = None, pseudonym_key: str | None = None,
) -> dict[str, Any]:
    """Create a privacy-safe, decision-required review artifact."""
    subgroups: list[dict[str, Any]] = []
    for session in sessions:
        row = session.public_dict()
        row.update({
            "stable_session_id": session.review_scope_fingerprint,
            "property_id_pseudo": pseudonym("property", session.property_id, pseudonym_key),
            "device_id_pseudo": pseudonym("device", session.device_id, pseudonym_key),
            "candidate_classification": classify_timing_session(row)[0],
            "owner_decision": "REQUIRED",
            "source_window_start_utc": session.from_utc.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
            "source_window_end_utc": session.to_utc.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
        })
        subgroups.append(row)
    payload = {
        **dict(report),
        "review_artifact_version": f"owner-behavior-incremental-review-v{version}",
        "predecessor_review_artifact": str(predecessor_path) if predecessor_path else None,
        "predecessor_review_artifact_checksum": _checksum(predecessor_path) if predecessor_path and predecessor_path.exists() else None,
        "source_snapshot_checksum": source_checksum,
        "approval_required": True,
        "manifest_status": "PENDING_REVIEW",
        "subgroups": subgroups,
    }
    payload["content_sha256"] = hashlib.sha256(_canonical_json(payload)).hexdigest()
    return payload


def prepare_incremental_review(payload: Mapping[str, Any], *, version: int | None = None) -> dict[str, Any]:
    """Freeze a candidate artifact as a decision-required review input."""
    entries = _review_entries(payload)
    prepared = dict(payload)
    prepared["review_artifact_version"] = (
        f"owner-behavior-incremental-review-v{version}"
        if version is not None else payload.get("review_artifact_version", "owner-behavior-incremental-review-v2")
    )
    prepared["manifest_status"] = "PENDING_REVIEW"
    prepared["approval_required"] = True
    prepared["subgroups"] = [
        {**dict(entries[stable_id]), "owner_decision": "REQUIRED"}
        for stable_id in sorted(entries)
    ]
    prepared.pop("content_sha256", None)
    prepared["content_sha256"] = hashlib.sha256(_canonical_json(prepared)).hexdigest()
    return prepared


def write_immutable_json(payload: Mapping[str, Any], path: Path) -> None:
    """Write an artifact once; an identical retry is idempotent."""
    encoded = json.dumps(payload, indent=2, sort_keys=True, default=str) + "\n"
    if path.exists():
        existing = path.read_text(encoding="utf-8")
        if existing != encoded:
            raise FileExistsError(f"immutable artifact already exists: {path}")
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(encoded, encoding="utf-8")


def _review_entries(payload: Mapping[str, Any]) -> dict[str, Mapping[str, Any]]:
    entries = payload.get("subgroups")
    if not isinstance(entries, list):
        raise ValueError("INCREMENTAL_REVIEW_SUBGROUPS_MISSING")
    result: dict[str, Mapping[str, Any]] = {}
    for entry in entries:
        if not isinstance(entry, Mapping):
            raise ValueError("INCREMENTAL_REVIEW_SUBGROUP_INVALID")
        stable_id = str(entry.get("stable_session_id") or "")
        if not stable_id or stable_id in result:
            raise ValueError("INCREMENTAL_REVIEW_IDENTITY_INVALID")
        result[stable_id] = entry
    return result


def build_incremental_manifest(
    review_payload: Mapping[str, Any], decisions: Mapping[str, str], *,
    previous_manifest_path: Path, output_version: int,
) -> dict[str, Any]:
    """Apply explicit decisions without changing predecessor decisions."""
    entries = _review_entries(review_payload)
    normalized = {str(key): str(value).upper() for key, value in decisions.items()}
    unknown = sorted(set(normalized) - set(entries))
    missing = sorted(set(entries) - set(normalized))
    if unknown or missing:
        raise ValueError(f"INCREMENTAL_REVIEW_DECISIONS_INCOMPLETE: unknown={unknown},missing={missing}")
    if any(value not in DECISIONS for value in normalized.values()):
        raise ValueError("INCREMENTAL_REVIEW_DECISION_INVALID")
    predecessor_checksum = _checksum(previous_manifest_path) if previous_manifest_path.exists() else None
    prior_payload: Mapping[str, Any] = {}
    if previous_manifest_path.exists():
        prior_payload = json.loads(previous_manifest_path.read_text(encoding="utf-8"))
    prior_ids = set(str(value) for value in prior_payload.get("approved_session_ids", []))
    prior_ids.update(str(value) for value in prior_payload.get("rejected_session_ids", []))
    prior_ids.update(str(value) for value in prior_payload.get("excluded_session_ids", []))
    overlap = prior_ids.intersection(normalized)
    if overlap:
        prior_decisions = {
            str(entry.get("stable_session_id")): str(entry.get("owner_decision", "")).upper()
            for entry in prior_payload.get("entries", [])
            if isinstance(entry, Mapping) and entry.get("stable_session_id")
        }
        if not all(prior_decisions.get(item) == normalized[item] for item in overlap):
            raise ValueError("INCREMENTAL_REVIEW_CONFLICT_WITH_PREDECESSOR")
        # Replaying the same immutable review is a no-op.  Returning the
        # predecessor prevents duplicate approvals/commands and keeps its
        # checksum stable.
        if len(overlap) == len(normalized):
            return dict(prior_payload)
        normalized = {key: value for key, value in normalized.items() if key not in overlap}
        entries = {key: value for key, value in entries.items() if key not in overlap}
    approved = sorted(stable_id for stable_id, decision in normalized.items() if decision == "APPROVE")
    rejected = sorted(stable_id for stable_id, decision in normalized.items() if decision == "REJECT")
    excluded = sorted(stable_id for stable_id, decision in normalized.items() if decision == "EXCLUDE")
    prior_approved = [str(value) for value in prior_payload.get("approved_session_ids", [])]
    prior_rejected = [str(value) for value in prior_payload.get("rejected_session_ids", [])]
    prior_excluded = [str(value) for value in prior_payload.get("excluded_session_ids", [])]
    previous_approved_count = int(prior_payload.get("approved_command_count") or 0)
    approved_new_commands = sum(
        int(entries[stable_id].get("successful_direct_manual_command_count") or 0)
        for stable_id in approved
    )
    manifest = {
        "manifest_version": f"owner-behavior-approved-v{output_version}",
        "previous_manifest": str(previous_manifest_path),
        "previous_manifest_checksum": predecessor_checksum,
        "source_review_artifact_checksum": review_payload.get("content_sha256"),
        "dataset_policy": INCREMENTAL_POLICY,
        "validation_mode": "OWNER_BEHAVIOR_VALIDATION",
        "approved_session_ids": sorted(dict.fromkeys((*prior_approved, *approved))),
        "rejected_session_ids": sorted(dict.fromkeys((*prior_rejected, *rejected))),
        "excluded_session_ids": sorted(dict.fromkeys((*prior_excluded, *excluded))),
        "approved_command_count": previous_approved_count + approved_new_commands,
        "new_approved_command_count": approved_new_commands,
        "property_scope": sorted({str(entries[item].get("property_id_pseudo")) for item in approved}),
        "entries": [
            {**dict(entries[stable_id]), "owner_decision": normalized[stable_id]}
            for stable_id in sorted(entries)
        ],
        "approval_required": False,
        "operational_database_modified": False,
        "production_provenance_modified": False,
    }
    manifest["content_sha256"] = hashlib.sha256(_canonical_json(manifest)).hexdigest()
    return manifest


def extract_incremental_approved_events(
    config: PipelineConfig,
    manifest: Mapping[str, Any],
) -> list[Any]:
    """Read newly approved rows by exact command fingerprint, SELECT-only."""
    approved_entries = [
        entry for entry in manifest.get("entries", [])
        if isinstance(entry, Mapping) and entry.get("owner_decision") == "APPROVE"
    ]
    fingerprints = {
        str(fingerprint)
        for entry in approved_entries
        for fingerprint in (entry.get("reviewed_command_fingerprints") or [])
    }
    if not fingerprints:
        return []
    starts = [_parse_utc(entry.get("source_window_start_utc")) for entry in approved_entries]
    ends = [_parse_utc(entry.get("source_window_end_utc")) for entry in approved_entries]
    start = min(value for value in starts if value is not None)
    end = max(value for value in ends if value is not None)
    with _connect(config) as connection:
        with connection.cursor() as cursor:
            try:
                cursor.execute(session_rows_sql(cursor), (start, start, end, end))
                rows = cursor.fetchall()
            except Exception as error:
                raise ReadOnlyQueryError(
                    error,
                    query_stage="incremental_approved_event_extraction",
                    query_identifier="owner_behavior.incremental_approved_session_rows",
                ) from error
    commands, _, _ = _parse_commands(rows)
    by_fingerprint = {command_fingerprint(command): command for command in commands}
    missing = fingerprints - set(by_fingerprint)
    if missing:
        raise ValueError("INCREMENTAL_APPROVED_COMMAND_MISSING")
    key = config.pseudonym_key.get_secret_value() if config.pseudonym_key else None
    events: list[Any] = []
    for entry in approved_entries:
        source = str(entry.get("physical_sources", ["SIMULATOR"])[0] if entry.get("physical_sources") else "SIMULATOR").upper()
        for fingerprint in entry.get("reviewed_command_fingerprints") or []:
            command = by_fingerprint[str(fingerprint)]
            events.append(_event_from_command(command, key, "DEVELOPMENT", source))
    if len({event.dataset_event_id for event in events}) != len(events):
        raise ValueError("INCREMENTAL_APPROVED_COMMAND_DUPLICATE")
    return events


def write_incremental_snapshot(
    events: list[Any], output_path: Path, metadata_path: Path, *,
    manifest_path: Path, previous_snapshot_metadata_path: Path,
) -> dict[str, Any]:
    """Write an immutable vN snapshot with deterministic content checksum."""
    if output_path.exists() or metadata_path.exists():
        raise FileExistsError("incremental snapshot artifacts already exist")
    import pyarrow.parquet as pq

    table = canonical_arrow_table(events, stage="SNAPSHOT_CONCAT")
    content_hash = hashlib.sha256(_canonical_rows(events)).hexdigest()
    previous_meta = read_snapshot_metadata(previous_snapshot_metadata_path)
    metadata = {
        "dataset_version": output_path.stem.replace(".parquet", ""),
        "schema_version": "schedule_opportunity_events_schema_v1",
        "dataset_policy": INCREMENTAL_POLICY,
        "validation_mode": "OWNER_BEHAVIOR_VALIDATION",
        "previous_snapshot_checksum": previous_meta.get("content_sha256"),
        "previous_snapshot_metadata": str(previous_snapshot_metadata_path),
        "manifest_path": str(manifest_path),
        "manifest_checksum": _checksum(manifest_path),
        "row_count": len(events),
        "event_count": len(events),
        "property_count": len({event.property_id_pseudo for event in events}),
        "distinct_local_dates": len({event.local_date for event in events}),
        "earliest_event": min((event.requested_at_utc.isoformat() for event in events), default=None),
        "latest_event": max((event.requested_at_utc.isoformat() for event in events), default=None),
        "content_sha256": content_hash,
        "operational_database_modified": False,
        "production_provenance_modified": False,
    }
    table = table.replace_schema_metadata({
        **dict(table.schema.metadata or {}),
        **{key.encode(): json.dumps(value, sort_keys=True, default=str).encode() for key, value in metadata.items()},
    })
    output_path.parent.mkdir(parents=True, exist_ok=True)
    metadata_path.parent.mkdir(parents=True, exist_ok=True)
    parquet_fd, parquet_tmp_name = tempfile.mkstemp(
        prefix=f".{output_path.name}.", suffix=".tmp", dir=output_path.parent,
    )
    metadata_fd, metadata_tmp_name = tempfile.mkstemp(
        prefix=f".{metadata_path.name}.", suffix=".tmp", dir=metadata_path.parent,
    )
    os.close(parquet_fd)
    os.close(metadata_fd)
    parquet_tmp = Path(parquet_tmp_name)
    metadata_tmp = Path(metadata_tmp_name)
    moved_output = False
    try:
        pq.write_table(table, parquet_tmp, compression="zstd", use_dictionary=True)
        # Validate the actual serialized file before publishing either final
        # artifact.  This catches write/read-back Arrow incompatibilities.
        readback = pq.read_table(parquet_tmp)
        cast_arrow_table_to_canonical(readback, stage="READ_BACK_V2")
        if readback.num_rows != len(events):
            raise ValueError("SNAPSHOT_READBACK_ROW_COUNT_MISMATCH")
        metadata_tmp.write_text(
            json.dumps(metadata, indent=2, sort_keys=True) + "\n", encoding="utf-8"
        )
        os.replace(parquet_tmp, output_path)
        moved_output = True
        os.replace(metadata_tmp, metadata_path)
    except Exception:
        if moved_output and output_path.exists():
            output_path.unlink()
        raise
    finally:
        for temporary in (parquet_tmp, metadata_tmp):
            if temporary.exists():
                temporary.unlink()
    return metadata


def refresh_readiness(events: Iterable[Any]) -> dict[str, Any]:
    """Recompute baseline, chronological evaluation, and per-property gates."""
    result = evaluate_per_property(
        list(events),
        BaselineConfig(
            validation_mode="OWNER_BEHAVIOR_VALIDATION",
            allowed_data_environments=("DEVELOPMENT",),
        ),
    )
    result["collection_loop_action"] = (
        "STOP_READY"
        if result["readiness"].get("PER_PROPERTY_MODEL_READINESS") == "READY"
        else "CONTINUE_COLLECTION"
    )
    return result
