"""Public schedule-opportunity feature contract facade."""

from casahost_ml.features.builders import build_schedule_opportunity_features
from casahost_ml.features.contracts import SCHEDULE_FEATURE_VERSION, schedule_opportunity_arrow_schema

__all__ = ["SCHEDULE_FEATURE_VERSION", "schedule_opportunity_arrow_schema", "build_schedule_opportunity_features"]
