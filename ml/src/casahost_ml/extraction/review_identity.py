from __future__ import annotations

"""Stable identities for human-reviewed Owner-behavior scopes.

The visible ``A-02`` style labels are presentation labels produced by the
segmentation order.  They are useful to a reviewer, but they are not a
lineage key: appending a command can change that ordinal.  This module keeps
the identity calculation small, deterministic, and independent of that
ordinal.  The identity contains no Owner PII or secrets.
"""

import hashlib
import json
from datetime import datetime, timezone
from typing import Any, Mapping, Sequence


REVIEW_SCOPE_IDENTITY_VERSION = "owner-behavior-review-scope-v1"
COMMAND_FINGERPRINT_VERSION = "owner-behavior-command-v1"


def _canonical(value: Mapping[str, Any]) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=True).encode("utf-8")


def _utc_text(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        parsed = value
    else:
        try:
            parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        except (TypeError, ValueError):
            return str(value)
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        return parsed.isoformat()
    return parsed.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def command_fingerprint(command: Any) -> str:
    """Return a deterministic opaque fingerprint for one source command.

    The immutable command id and exact UTC instant are included so a later
    command cannot silently take the place of a reviewed row.  Only the
    resulting digest is persisted in review artifacts.
    """
    payload = {
        "version": COMMAND_FINGERPRINT_VERSION,
        "command_id": int(command.command_id),
        "property_id": int(command.property_id),
        "device_id": int(command.device_id),
        "controller_node_id": int(command.controller_node_id),
        "capability": str(command.capability).upper(),
        "requested_at_utc": _utc_text(command.requested_at_utc),
        "action_token": str(command.action_token),
    }
    return hashlib.sha256(_canonical(payload)).hexdigest()


def _parent_scope(entry: Mapping[str, Any] | None) -> dict[str, Any]:
    if not entry:
        return {}
    result: dict[str, Any] = {}
    for key in ("property_id", "device_id", "controller_node_id", "capability_code"):
        if key in entry:
            result[key] = entry[key]
    for key in ("from_utc", "to_utc"):
        if key in entry:
            result[key] = _utc_text(entry[key])
    return result


def scope_identity_fields(session: Mapping[str, Any],
                          parent_entry: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """Build the reviewed-scope identity payload without the ordinal label."""
    scope = _parent_scope(parent_entry)
    # New review artifacts may carry exact bounds and command fingerprints.
    # Legacy public artifacts only have second-resolution local bounds; those
    # remain explicitly marked as metadata scopes and are never treated as an
    # exact command membership proof.
    for key in ("property_id", "device_id", "controller_node_id", "capability_code",
                "from_utc", "to_utc"):
        if key in session:
            scope[key] = _utc_text(session[key]) if key.endswith("_utc") else session[key]
    command_fps = session.get("reviewed_command_fingerprints")
    if isinstance(command_fps, Sequence) and not isinstance(command_fps, (str, bytes)):
        command_fps = sorted(str(value) for value in command_fps)
    else:
        command_fps = []
    fields: dict[str, Any] = {
        "version": REVIEW_SCOPE_IDENTITY_VERSION,
        "scope": scope,
        "local_date": str(session.get("local_date") or ""),
        "local_start_time": str(session.get("local_start_time") or ""),
        "local_end_time": str(session.get("local_end_time") or ""),
        "successful_direct_manual_command_count": int(
            session.get("successful_direct_manual_command_count") or 0
        ),
        "action_value_distribution": {
            str(action): int(count)
            for action, count in sorted((session.get("action_value_distribution") or {}).items())
        },
        "reviewed_command_fingerprints": command_fps,
    }
    return fields


def review_scope_fingerprint(session: Mapping[str, Any],
                             parent_entry: Mapping[str, Any] | None = None) -> str:
    """Hash the exact reviewed scope, never the presentation subgroup id."""
    existing = session.get("review_scope_fingerprint")
    # A newly generated artifact already contains the identity calculated from
    # exact UTC bounds.  Public serialization intentionally omits those bounds,
    # so do not recompute a different value from the broader parent scope.
    if existing:
        return str(existing)
    return hashlib.sha256(_canonical(scope_identity_fields(session, parent_entry))).hexdigest()


def identity_quality(session: Mapping[str, Any]) -> str:
    fingerprints = session.get("reviewed_command_fingerprints")
    if isinstance(fingerprints, Sequence) and not isinstance(fingerprints, (str, bytes)) and fingerprints:
        return "EXACT_COMMAND_MEMBERSHIP"
    return "LEGACY_METADATA_SCOPE"
