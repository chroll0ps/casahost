from __future__ import annotations

"""Versioned target taxonomy for the hierarchical next-action task.

The R4 feature artifact remains immutable.  This module derives a v2 target
identity from those rows without treating a numeric/categorical parameter as a
new action class.
"""

from dataclasses import dataclass
from enum import StrEnum
from typing import Mapping


TARGET_TAXONOMY_VERSION = "next_action_identity_v2"


class ParameterSemantics(StrEnum):
    NO_PARAMETER = "NO_PARAMETER"
    CATEGORICAL_PARAMETER = "CATEGORICAL_PARAMETER"
    ORDINAL_PARAMETER = "ORDINAL_PARAMETER"
    CONTINUOUS_NUMERIC_PARAMETER = "CONTINUOUS_NUMERIC_PARAMETER"
    OTHER_UNSUPPORTED = "OTHER_UNSUPPORTED"


# These are the capabilities accepted by the R1 normalizer.  Keeping the map
# explicit prevents a new backend capability from silently entering a model.
CAPABILITY_PARAMETER_SEMANTICS: dict[str, ParameterSemantics] = {
    "TURN_ON": ParameterSemantics.NO_PARAMETER,
    "TURN_OFF": ParameterSemantics.NO_PARAMETER,
    "LOCK": ParameterSemantics.NO_PARAMETER,
    "UNLOCK": ParameterSemantics.NO_PARAMETER,
    "OPEN": ParameterSemantics.NO_PARAMETER,
    "CLOSE": ParameterSemantics.NO_PARAMETER,
    "SET_MODE": ParameterSemantics.CATEGORICAL_PARAMETER,
    "SET_FAN_SPEED": ParameterSemantics.CATEGORICAL_PARAMETER,
    "SET_POSITION": ParameterSemantics.ORDINAL_PARAMETER,
    "SET_BRIGHTNESS": ParameterSemantics.CONTINUOUS_NUMERIC_PARAMETER,
    "SET_TEMPERATURE": ParameterSemantics.CONTINUOUS_NUMERIC_PARAMETER,
}


@dataclass(frozen=True)
class ActionIdentity:
    device_id_pseudo: str
    device_type: str
    capability: str
    normalized_action: str

    def as_string(self) -> str:
        return "|".join((self.device_id_pseudo, self.device_type,
                         self.capability, self.normalized_action))

    @classmethod
    def parse(cls, value: str) -> "ActionIdentity":
        parts = value.split("|")
        if len(parts) != 4 or any(not item or item == "null" for item in parts):
            raise ValueError("INVALID_NEXT_ACTION_IDENTITY_V2")
        return cls(*parts)


def parameter_semantics(capability: str | None) -> ParameterSemantics:
    return CAPABILITY_PARAMETER_SEMANTICS.get(
        str(capability or "").upper(), ParameterSemantics.OTHER_UNSUPPORTED
    )


def _component(row: Mapping[str, object], name: str) -> str:
    value = row.get(name)
    if value is None or str(value) == "":
        raise ValueError(f"MISSING_TARGET_COMPONENT:{name}")
    return str(value)


def action_identity_components(row: Mapping[str, object]) -> ActionIdentity:
    """Return the v2 primary identity; normalized_value is deliberately absent."""
    return ActionIdentity(
        _component(row, "target_next_device_id_pseudo"),
        _component(row, "target_next_device_type"),
        _component(row, "target_next_capability"),
        _component(row, "target_next_normalized_action"),
    )


def primary_action_identity(row: Mapping[str, object]) -> str:
    return action_identity_components(row).as_string()


def parse_primary_action_identity(value: str) -> ActionIdentity:
    return ActionIdentity.parse(value)


def legacy_flat_target_identity(row: Mapping[str, object]) -> str:
    """The R5.0 identity, retained only for diagnostics/comparison."""
    return "|".join(str(row.get(name) or "null") for name in (
        "target_next_device_id_pseudo", "target_next_device_type",
        "target_next_capability", "target_next_normalized_action",
        "target_next_normalized_value",
    ))


def parameter_value(row: Mapping[str, object]) -> str | None:
    """Return an approved parameter target, never arbitrary raw JSON."""
    semantics = parameter_semantics(str(row.get("target_next_capability") or ""))
    value = row.get("target_next_normalized_value")
    if semantics is ParameterSemantics.NO_PARAMETER:
        return None
    if value is None or str(value) == "":
        return None
    return str(value)


def taxonomy_dimension_report(rows: list[Mapping[str, object]]) -> dict:
    """Explain exactly how the old flat class count expanded."""
    dimensions = {
        "device_id": "target_next_device_id_pseudo",
        "device_type": "target_next_device_type",
        "capability": "target_next_capability",
        "normalized_action": "target_next_normalized_action",
        "normalized_value": "target_next_normalized_value",
    }
    counts = {name: len({row.get(field) for row in rows}) for name, field in dimensions.items()}
    old_r4 = len({(
        row.get("target_next_device_id_pseudo"), row.get("target_next_device_type"),
        row.get("target_next_capability"), row.get("target_next_normalized_action"),
    ) for row in rows})
    old_r5 = len({legacy_flat_target_identity(row) for row in rows})
    primary = len({primary_action_identity(row) for row in rows}) if rows else 0
    parameterized = len({legacy_flat_target_identity(row) for row in rows
                         if parameter_semantics(str(row.get("target_next_capability") or ""))
                         is not ParameterSemantics.NO_PARAMETER})
    return {
        "taxonomy_version": TARGET_TAXONOMY_VERSION,
        "r4_diagnostic_target_classes": old_r4,
        "r5_flat_target_classes": old_r5,
        "r5_1_primary_target_classes": primary,
        "unique_value_counts": counts,
        "parameterized_flat_classes": parameterized,
        "primary_identity_fields": ["device_id_pseudo", "device_type", "capability", "normalized_action"],
        "parameter_excluded_from_primary_identity": True,
    }
