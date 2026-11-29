from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Mapping, Sequence


NUMERIC_FEATURES = (
    "local_hour", "hour_sin", "hour_cos", "day_of_week", "dow_sin", "dow_cos",
    "is_weekend", "minutes_since_previous_action", "minutes_since_same_action",
    "same_action_count_1d", "same_action_count_7d", "same_action_count_30d",
    "device_action_count_1d", "device_action_count_7d", "distinct_days_same_action_7d",
    "distinct_days_same_action_30d", "recent_same_action_frequency",
    "same_action_recency_minutes", "same_device_recency_minutes",
)
CATEGORICAL_FEATURES = (
    "room_id_pseudo", "previous_device_id_pseudo", "previous_device_type",
    "previous_capability", "previous_normalized_action", "previous_normalized_value",
)
FEATURE_NAMES = NUMERIC_FEATURES + CATEGORICAL_FEATURES


@dataclass
class DeterministicFeatureEncoder:
    """Stable ordinal encoding with explicit unknown category zero."""

    vocabularies: dict[str, dict[str, int]] = field(default_factory=dict)

    def fit(self, rows: Sequence[Mapping[str, object]]) -> "DeterministicFeatureEncoder":
        self.vocabularies = {}
        for name in CATEGORICAL_FEATURES:
            values = sorted({str(row.get(name)) for row in rows if row.get(name) is not None})
            self.vocabularies[name] = {value: index + 1 for index, value in enumerate(values)}
        return self

    def transform(self, rows: Sequence[Mapping[str, object]]) -> list[list[float]]:
        if not self.vocabularies and rows:
            raise ValueError("FEATURE_ENCODER_NOT_FIT")
        matrix: list[list[float]] = []
        for row in rows:
            values: list[float] = []
            for name in NUMERIC_FEATURES:
                value = row.get(name)
                values.append(0.0 if value is None else float(value))
            for name in CATEGORICAL_FEATURES:
                values.append(float(self.vocabularies.get(name, {}).get(str(row.get(name)), 0)))
            matrix.append(values)
        return matrix

    def to_dict(self) -> dict:
        return {"feature_names": list(FEATURE_NAMES), "numeric_features": list(NUMERIC_FEATURES),
                "categorical_features": list(CATEGORICAL_FEATURES), "vocabularies": self.vocabularies}

    @classmethod
    def from_dict(cls, payload: dict) -> "DeterministicFeatureEncoder":
        return cls(vocabularies={str(key): {str(k): int(v) for k, v in value.items()}
                                 for key, value in payload.get("vocabularies", {}).items()})
