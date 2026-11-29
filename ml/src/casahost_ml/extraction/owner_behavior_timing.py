from __future__ import annotations

"""Owner-attested timing classification for bounded offline review sessions.

This module is deliberately separate from session segmentation and approval.
It consumes the already-generated review artifact, applies the explicit
Owner timing rule, and emits research labels only.  It never writes to
PostgreSQL or changes ``owner_decision``/approval manifests.
"""

import json
from collections import defaultdict
from pathlib import Path
from typing import Any, Literal, Mapping


TimingClassification = Literal["YES_CANDIDATE", "NO_CANDIDATE", "UNSURE"]


def _number(value: Any) -> float | None:
    if value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def classify_timing_session(session: Mapping[str, Any]) -> tuple[TimingClassification, str]:
    """Apply the conservative Owner-attested timing rule to one session.

    The source artifact stores interval summaries rather than raw timestamps.
    ``shortest_inter_command_seconds`` and
    ``longest_inter_command_seconds`` are sufficient to prove the two
    homogeneous boundary cases; all other multi-command shapes abstain.
    """
    count = session.get("successful_direct_manual_command_count")
    try:
        command_count = int(count)
    except (TypeError, ValueError):
        command_count = 0
    if command_count == 1:
        return "YES_CANDIDATE", "Single successful command; no inter-command gap requires classification."
    if command_count < 1:
        return "UNSURE", "Command count is missing or invalid, so timing cannot be classified safely."

    shortest = _number(session.get("shortest_inter_command_seconds"))
    longest = _number(session.get("longest_inter_command_seconds"))
    if shortest is None or longest is None:
        return "UNSURE", "Multiple commands have incomplete interval evidence."
    if shortest < 0 or longest < 0 or shortest > longest:
        return "UNSURE", "Interval evidence is invalid, so timing cannot be classified safely."
    if shortest >= 30.0:
        return "YES_CANDIDATE", "Every observed inter-command gap is at least 30 seconds."
    if longest <= 10.0:
        return "NO_CANDIDATE", "Every observed inter-command gap is at most 10 seconds."
    return (
        "UNSURE",
        "Timing is mixed or falls between the 10-second and 30-second boundaries; conservative separation is not possible.",
    )


def _timing_summary(session: Mapping[str, Any]) -> str:
    shortest = session.get("shortest_inter_command_seconds")
    median = session.get("median_inter_command_seconds")
    longest = session.get("longest_inter_command_seconds")
    return f"min={shortest}s, median={median}s, max={longest}s"


def _public_session(session: Mapping[str, Any], classification: TimingClassification,
                    reason: str) -> dict[str, Any]:
    """Copy only the approved review fields; never include raw row data."""
    fields = (
        "subgroup_id", "parent_group", "device_name", "capability", "local_date",
        "local_start_time", "local_end_time", "successful_direct_manual_command_count",
        "shortest_inter_command_seconds", "median_inter_command_seconds",
        "longest_inter_command_seconds", "burst_indicator",
        "repeated_alternating_pattern_indicator", "likely_interaction_character",
        "review_scope_fingerprint", "reviewed_command_fingerprints",
    )
    result = {field: session.get(field) for field in fields}
    result["existing_likely_interaction_character"] = result.pop("likely_interaction_character")
    result["timing_classification"] = classification
    result["classification_reason"] = reason
    # Preserve the accepted review boundary.  This is a label, not an
    # approval, and is intentionally required to remain REQUIRED.
    result["owner_decision"] = session.get("owner_decision", "REQUIRED")
    return result


def _review_row(session: Mapping[str, Any], classification: TimingClassification,
                reason: str) -> dict[str, Any]:
    """Build a compact Owner-facing review row without operational IDs."""
    row: dict[str, Any] = {
        "subgroup_id": session.get("subgroup_id"),
        "parent_group": session.get("parent_group"),
        "timing_classification": classification,
        "local_date": session.get("local_date"),
        "device_action": f"{session.get('device_name')} / {session.get('capability')}",
        "command_count": session.get("successful_direct_manual_command_count"),
        "timing_summary": _timing_summary(session),
        "classification_reason": reason,
        "owner_decision": session.get("owner_decision", "REQUIRED"),
    }
    if classification == "YES_CANDIDATE":
        # YES rows are intentionally reduced to the sanity-check fields
        # requested by the Owner; NO/UNSURE rows retain the detail above.
        return {
            key: row[key]
            for key in (
                "subgroup_id", "local_date", "device_action", "command_count",
                "timing_summary",
            )
        }
    return row


def classify_timing_payload(payload: Mapping[str, Any]) -> dict[str, Any]:
    """Classify every subgroup in a session-review JSON payload."""
    source_sessions = payload.get("subgroups")
    sessions = source_sessions if isinstance(source_sessions, list) else []
    classified: list[dict[str, Any]] = []
    review_rows: list[dict[str, Any]] = []
    totals: dict[str, int] = {label: 0 for label in ("YES_CANDIDATE", "NO_CANDIDATE", "UNSURE")}
    command_totals: dict[str, int] = {label: 0 for label in totals}
    by_parent: dict[str, dict[str, int]] = defaultdict(
        lambda: {"total_sessions": 0, **{label: 0 for label in totals},
                 **{f"commands_{label}": 0 for label in totals}}
    )
    for source in sessions:
        if not isinstance(source, Mapping):
            continue
        classification, reason = classify_timing_session(source)
        classified.append(_public_session(source, classification, reason))
        review_rows.append(_review_row(source, classification, reason))
        totals[classification] += 1
        command_count = source.get("successful_direct_manual_command_count")
        try:
            command_totals[classification] += int(command_count or 0)
        except (TypeError, ValueError):
            pass
        parent = str(source.get("parent_group") or "UNKNOWN")
        by_parent[parent]["total_sessions"] += 1
        by_parent[parent][classification] += 1
        try:
            by_parent[parent][f"commands_{classification}"] += int(command_count or 0)
        except (TypeError, ValueError):
            pass

    # Stable parent ordering makes repeated runs semantically reproducible.
    ordered_parent = {
        parent: by_parent[parent]
        for parent in sorted(by_parent)
    }
    return {
        "classification_version": "owner-attested-timing-v1",
        "source_review_artifact": "owner_behavior_session_review.v1.json",
        "policy": "OWNER_ATTESTED_OFFLINE_RESEARCH_ONLY",
        "timing_rule": {
            "yes_candidate": "single command OR every inter-command gap >= 30 seconds",
            "no_candidate": "multi-command session AND every inter-command gap <= 10 seconds",
            "unsure": "all other timing shapes or incomplete interval evidence",
        },
        "approval_required": True,
        "manifest_status": "PENDING_REVIEW",
        "owner_decision_values": ["YES", "NO", "UNSURE"],
        "total_sessions": len(classified),
        "yes_candidate_sessions": totals["YES_CANDIDATE"],
        "no_candidate_sessions": totals["NO_CANDIDATE"],
        "unsure_sessions": totals["UNSURE"],
        "commands_represented_by_yes_candidate": command_totals["YES_CANDIDATE"],
        "commands_represented_by_no_candidate": command_totals["NO_CANDIDATE"],
        "commands_represented_by_unsure": command_totals["UNSURE"],
        "by_parent_group": ordered_parent,
        "subgroups": classified,
        "human_review_table": review_rows,
        "source_runtime_status": payload.get("runtime_status"),
        "source_subgroup_count": payload.get("subgroup_count", len(sessions)),
    }


def classify_timing_file(input_path: Path) -> dict[str, Any]:
    """Read an existing review artifact and classify it without side effects."""
    payload = json.loads(input_path.read_text(encoding="utf-8"))
    if not isinstance(payload, Mapping):
        raise ValueError("session review artifact must contain a JSON object")
    return classify_timing_payload(payload)


def write_timing_classification(payload: Mapping[str, Any], output_path: Path) -> None:
    """Write the versioned offline artifact without operational side effects."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
