"""Public next-action feature contract facade."""

from casahost_ml.features.builders import build_next_action_features
from casahost_ml.features.contracts import NEXT_ACTION_FEATURE_VERSION, next_action_arrow_schema

__all__ = ["NEXT_ACTION_FEATURE_VERSION", "next_action_arrow_schema", "build_next_action_features"]
