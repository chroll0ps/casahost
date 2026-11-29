from __future__ import annotations

import json
import re
from decimal import Decimal, InvalidOperation
from typing import Any


ACTION_CAPABILITIES = {
    "TURN_ON", "TURN_OFF", "SET_BRIGHTNESS", "SET_TEMPERATURE", "SET_MODE",
    "SET_FAN_SPEED", "LOCK", "UNLOCK", "OPEN", "CLOSE", "SET_POSITION",
}


def normalize_action(capability: str, parameters_json: str | None,
                     capability_metadata: dict[str, Any] | None = None) -> tuple[str, str | None] | tuple[None, str]:
    """Return an allow-listed action/value or an exclusion reason.

    Raw parameters are parsed only in memory and never copied into a dataset
    row. Bounds follow the existing CASAHOST capability contract where it is
    explicit; malformed or unbounded values are excluded.
    """
    capability = (capability or "").strip().upper()
    if capability not in ACTION_CAPABILITIES:
        return None, "UNSUPPORTED_ACTION"
    if capability in {"TURN_ON", "TURN_OFF"}:
        return ("ON" if capability == "TURN_ON" else "OFF"), None
    if capability in {"LOCK", "UNLOCK"}:
        return ("LOCKED" if capability == "LOCK" else "UNLOCKED"), None
    if capability in {"OPEN", "CLOSE"}:
        return ("OPEN" if capability == "OPEN" else "CLOSED"), None

    try:
        parsed: Any = json.loads(parameters_json or "{}")
    except (TypeError, json.JSONDecodeError):
        return None, "INVALID_PARAMETER"
    if not isinstance(parsed, dict):
        return None, "INVALID_PARAMETER"

    key = {
        "SET_BRIGHTNESS": "brightness",
        "SET_TEMPERATURE": "temperature",
        "SET_MODE": "mode",
        "SET_FAN_SPEED": "fanSpeed",
        "SET_POSITION": "position",
    }[capability]
    value = parsed.get(key)
    if value is None and key == "fanSpeed":
        value = parsed.get("fan_speed")
    if value is None and key in {"brightness", "temperature", "position"}:
        value = parsed.get("value")
    if value is None and key == "temperature":
        value = parsed.get("targetTemperature")
    if isinstance(value, bool):
        return None, "INVALID_PARAMETER"
    if capability in {"SET_BRIGHTNESS", "SET_TEMPERATURE", "SET_POSITION"}:
        try:
            number = Decimal(str(value))
        except (InvalidOperation, ValueError, TypeError):
            return None, "INVALID_PARAMETER"
        if not number.is_finite() or number.as_tuple().exponent < -6 or len(number.as_tuple().digits) > 20:
            return None, "INVALID_PARAMETER"
        minimum = Decimal("0") if capability in {"SET_BRIGHTNESS", "SET_POSITION"} else None
        maximum = Decimal("100") if capability in {"SET_BRIGHTNESS", "SET_POSITION"} else None
        if capability_metadata:
            if capability_metadata.get("min_value") is not None:
                minimum = Decimal(str(capability_metadata["min_value"]))
            if capability_metadata.get("max_value") is not None:
                maximum = Decimal(str(capability_metadata["max_value"]))
        if ((minimum is not None and number < minimum)
                or (maximum is not None and number > maximum)):
            return None, "INVALID_PARAMETER"
        return capability, format(number.normalize(), "f")
    if not isinstance(value, str):
        return None, "INVALID_PARAMETER"
    value = value.strip().upper()
    if not value or len(value) > 32 or not re.fullmatch(r"[A-Z0-9_-]+", value):
        return None, "INVALID_PARAMETER"
    if capability_metadata and capability_metadata.get("allowed_values_json"):
        try:
            allowed = json.loads(capability_metadata["allowed_values_json"])
        except (TypeError, json.JSONDecodeError):
            return None, "INVALID_PARAMETER"
        if not isinstance(allowed, list) or value not in {str(item).strip().upper() for item in allowed}:
            return None, "INVALID_PARAMETER"
    return capability, value
