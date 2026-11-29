from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Mapping, Sequence

from casahost_ml.models.baselines import evaluate_baselines
from casahost_ml.models.encoding import DeterministicFeatureEncoder, FEATURE_NAMES
from casahost_ml.models.readiness import (
    NextActionReadinessConfig,
    assess_next_action_readiness,
    target_identity,
)
from casahost_ml.models.taxonomy import (
    TARGET_TAXONOMY_VERSION,
    parse_primary_action_identity,
)
from casahost_ml.features.contracts import stable_id
from casahost_ml.models.contracts import NextActionPredictionV1, PredictedAction, PredictionDecision


class ModelDependencyError(RuntimeError):
    code = "MODEL_DEPENDENCY_MISSING"


def _package_version(name: str) -> str | None:
    try:
        from importlib.metadata import version
        return version(name)
    except Exception:
        return None


def chronological_split(rows: Sequence[Mapping[str, object]], holdout_days: int = 7) -> tuple[list, list]:
    if not rows:
        return [], []
    latest = max(row["observation_local_date"] for row in rows)
    cutoff = latest - timedelta(days=holdout_days - 1)
    ordered = sorted(rows, key=lambda row: (row["observation_cutoff_utc"], row["feature_row_id"]))
    return ([row for row in ordered if row["observation_local_date"] < cutoff],
            [row for row in ordered if row["observation_local_date"] >= cutoff])


def _manual_class_metrics(actual: list[str], predicted: list[str], labels: list[str], probabilities: list[list[float]] | None = None,
                          *, top_k_predictions: list[list[str]] | None = None) -> dict:
    if not actual:
        return {"top_1_accuracy": "NOT_EVALUABLE", "coverage": "NOT_EVALUABLE"}
    correct = sum(left == right for left, right in zip(actual, predicted))
    per_class: dict[str, dict] = {}
    f1_values: list[float] = []
    weighted_values: list[tuple[float, int]] = []
    for label in labels:
        tp = sum(true == label and guess == label for true, guess in zip(actual, predicted))
        fp = sum(true != label and guess == label for true, guess in zip(actual, predicted))
        fn = sum(true == label and guess != label for true, guess in zip(actual, predicted))
        precision = tp / (tp + fp) if tp + fp else None
        recall = tp / (tp + fn) if tp + fn else None
        f1 = 2 * precision * recall / (precision + recall) if precision is not None and recall is not None and precision + recall else None
        per_class[label] = {"precision": precision, "recall": recall, "f1": f1, "support": tp + fn}
        if f1 is not None:
            f1_values.append(f1)
            weighted_values.append((f1, tp + fn))
    result = {
        "top_1_accuracy": round(correct / len(actual), 6),
        "macro_precision": _macro(per_class, "precision"),
        "macro_recall": _macro(per_class, "recall"),
        "macro_f1": round(sum(f1_values) / len(f1_values), 6) if f1_values else "NOT_EVALUABLE",
        "weighted_f1": round(sum(score * weight for score, weight in weighted_values) / sum(weight for _, weight in weighted_values), 6) if weighted_values else "NOT_EVALUABLE",
        "per_class": per_class,
        "coverage": 1.0,
        "abstention_rate": 0.0,
    }
    if top_k_predictions is not None:
        for k in (2, 3):
            result[f"top_{k}_accuracy"] = round(
                sum(truth in guesses[:k] for truth, guesses in zip(actual, top_k_predictions)) / len(actual), 6
            )
    if probabilities:
        result["log_loss"] = _log_loss(actual, probabilities, labels)
    return result


def _system_metrics(actual: list[str], predictions: list[str | None], *, unsupported_count: int,
                    low_confidence_count: int = 0) -> dict:
    total = len(actual) + unsupported_count
    covered = sum(prediction is not None for prediction in predictions)
    correct = sum(truth == prediction for truth, prediction in zip(actual, predictions) if prediction is not None)
    return {
        "prediction_coverage": round(covered / total, 6) if total else 0.0,
        "abstention_rate": round(1 - covered / total, 6) if total else 1.0,
        "unsupported_abstention_count": unsupported_count,
        "low_confidence_abstention_count": low_confidence_count,
        "system_supported_accuracy": round(correct / len(actual), 6) if actual else "NOT_EVALUABLE",
        "evaluation_events": total,
    }


def _macro(values: dict[str, dict], field: str) -> float | str:
    defined = [float(item[field]) for item in values.values() if item[field] is not None]
    return round(sum(defined) / len(defined), 6) if defined else "NOT_EVALUABLE"


def _log_loss(actual: list[str], probabilities: list[list[float]], labels: list[str]) -> float | str:
    import math
    index = {label: i for i, label in enumerate(labels)}
    if not probabilities or any(label not in index for label in actual):
        return "NOT_EVALUABLE"
    losses = []
    for truth, row in zip(actual, probabilities):
        probability = max(min(float(row[index[truth]]), 1 - 1e-15), 1e-15)
        losses.append(-math.log(probability))
    return round(sum(losses) / len(losses), 6) if losses else "NOT_EVALUABLE"


def _calibration_metrics(actual: list[str], probabilities: list[list[float]], labels: list[str], *, minimum_support: int = 5) -> dict:
    counts = {label: actual.count(label) for label in labels}
    if not actual or any(count < minimum_support for count in counts.values()):
        return {"status": "CALIBRATION_NOT_READY", "reason": "INSUFFICIENT_HOLDOUT_SUPPORT"}
    # Multiclass top-confidence reliability; kept diagnostic-only and never
    # exposed as Owner-facing certainty.
    bins: dict[int, list[tuple[float, bool]]] = {index: [] for index in range(10)}
    index = {label: i for i, label in enumerate(labels)}
    for truth, row in zip(actual, probabilities):
        best = max(range(len(row)), key=row.__getitem__)
        confidence = float(row[best])
        bucket = min(9, int(confidence * 10))
        bins[bucket].append((confidence, labels[best] == truth))
    total = len(actual)
    ece = sum(
        len(values) / total * abs(sum(score for score, _ in values) / len(values) -
                                  sum(correct for _, correct in values) / len(values))
        for values in bins.values() if values
    )
    return {"status": "READY", "expected_calibration_error": round(ece, 6), "method": "top_confidence_binned"}


def choose_abstention_threshold(actual: list[str], probabilities: list[list[float]], labels: list[str], *, minimum_precision: float = 0.60) -> dict:
    """Select a threshold from validation evidence, never from an arbitrary 0.5."""
    if not actual or not probabilities:
        return {"status": "NOT_EVALUABLE", "threshold": None, "method": "NO_VALIDATION_DATA"}
    candidates = []
    for threshold in [round(0.50 + i * 0.05, 2) for i in range(10)]:
        accepted = [(truth, max(enumerate(row), key=lambda item: item[1]), max(row)) for truth, row in zip(actual, probabilities)]
        accepted = [(truth, labels[predicted], score) for truth, (predicted, _), score in accepted if score >= threshold]
        precision = sum(truth == guess for truth, guess, _ in accepted) / len(accepted) if accepted else 0.0
        coverage = len(accepted) / len(actual)
        candidates.append({"threshold": threshold, "precision": round(precision, 6), "coverage": round(coverage, 6)})
    eligible = [item for item in candidates if item["precision"] >= minimum_precision and item["coverage"] > 0]
    selected = max(eligible or candidates, key=lambda item: (item["coverage"], -item["threshold"]))
    return {"status": "PASS" if eligible else "INSUFFICIENT_EVIDENCE", "threshold": selected["threshold"],
            "minimum_precision": minimum_precision, "method": "validation_precision_coverage_grid", "candidates": candidates}


@dataclass
class NextActionRankerV1:
    property_id_pseudo: str
    model_version: str = "next_action_ranker_v1"
    feature_version: str = "next_action_features_v1"
    random_seed: int = 42
    model: object | None = None
    encoder: DeterministicFeatureEncoder | None = None
    target_mapping: dict[str, int] = field(default_factory=dict)
    supported_action_domain: list[str] = field(default_factory=list)
    abstention_policy: dict = field(default_factory=lambda: {"decision": "ABSTAIN", "reason": "MODEL_NOT_READY"})
    training_status: str = "DATA_NOT_READY"

    def fit(self, rows: Sequence[Mapping[str, object]], *, readiness_config: NextActionReadinessConfig | None = None) -> dict:
        if any(row.get("property_id_pseudo") != self.property_id_pseudo for row in rows):
            raise ValueError("PROPERTY_SCOPE_MISMATCH")
        readiness = assess_next_action_readiness(rows, config=readiness_config)
        if readiness["status"] != "PASS":
            self.training_status = "DATA_NOT_READY"
            return {"status": "DATA_NOT_READY", "readiness": readiness}
        train, validation = chronological_split(rows, (readiness_config or NextActionReadinessConfig()).holdout_days)
        supported_labels = set(readiness.get("supported_action_domain", []))
        self.supported_action_domain = sorted(supported_labels)
        train = [row for row in train if target_identity(row) in supported_labels]
        supported_validation = [row for row in validation if target_identity(row) in supported_labels]
        unsupported_validation = [row for row in validation if target_identity(row) not in supported_labels]
        labels = sorted({target_identity(row) for row in train})
        if len(labels) < 2:
            self.training_status = "DATA_NOT_READY"
            return {"status": "DATA_NOT_READY", "reason": "SINGLE_TARGET_CLASS", "readiness": readiness}
        try:
            from xgboost import XGBClassifier
        except ImportError as error:
            self.training_status = "FAILED"
            raise ModelDependencyError("xgboost is required for a ready R5 ranker") from error
        self.encoder = DeterministicFeatureEncoder().fit(train)
        x_train = self.encoder.transform(train)
        y_train = [labels.index(target_identity(row)) for row in train]
        self.target_mapping = {label: index for index, label in enumerate(labels)}
        self.model = XGBClassifier(
            objective="multi:softprob", num_class=len(labels), n_estimators=80,
            max_depth=3, learning_rate=0.05, subsample=1.0, colsample_bytree=1.0,
            eval_metric="mlogloss", random_state=self.random_seed, n_jobs=1,
            tree_method="hist",
        )
        self.model.fit(x_train, y_train)
        probabilities = self.predict_proba(supported_validation)
        predictions = [labels[max(range(len(row)), key=row.__getitem__)] for row in probabilities]
        actual = [target_identity(row) for row in supported_validation]
        top_k_predictions = [
            [labels[index] for index in sorted(range(len(row)), key=row.__getitem__, reverse=True)]
            for row in probabilities
        ]
        evaluation = _manual_class_metrics(actual, predictions, labels, probabilities, top_k_predictions=top_k_predictions)
        evaluation["calibration"] = _calibration_metrics(actual, probabilities, labels)
        self.abstention_policy = choose_abstention_threshold(actual, probabilities, labels)
        threshold = self.abstention_policy.get("threshold")
        accepted_predictions = [
            prediction if threshold is None or max(probability) >= float(threshold) else None
            for prediction, probability in zip(predictions, probabilities)
        ]
        evaluation["system"] = _system_metrics(
            actual, accepted_predictions, unsupported_count=len(unsupported_validation),
            low_confidence_count=sum(value is None for value in accepted_predictions),
        )
        self.training_status = "TRAINED"
        baseline = evaluate_baselines(rows, supported_labels=supported_labels)
        baseline_score = baseline.get("baselines", {}).get("BASELINE_CONDITIONAL_RECENCY_FREQUENCY", {}).get("top_1_accuracy")
        model_score = evaluation.get("top_1_accuracy")
        if not isinstance(model_score, (int, float)) or not isinstance(baseline_score, (int, float)):
            comparison = "INSUFFICIENT_EVALUATION_DATA"
        elif model_score > baseline_score:
            comparison = "MODEL_BETTER"
        elif model_score < baseline_score:
            comparison = "BASELINE_BETTER"
        else:
            comparison = "NO_MEANINGFUL_IMPROVEMENT"
        return {"status": "TRAINED", "readiness": readiness, "evaluation": evaluation,
                "baseline": baseline, "baseline_comparison": comparison,
                "target_mapping": self.target_mapping,
                "abstention_policy": self.abstention_policy}

    def predict_proba(self, rows: Sequence[Mapping[str, object]]) -> list[list[float]]:
        if self.model is None or self.encoder is None:
            raise ValueError("MODEL_NOT_READY")
        if any(row.get("property_id_pseudo") != self.property_id_pseudo for row in rows):
            raise ValueError("PROPERTY_SCOPE_MISMATCH")
        return self.model.predict_proba(self.encoder.transform(rows)).tolist()

    def predict_one(self, row: Mapping[str, object], *, timing_estimator: object | None = None) -> NextActionPredictionV1:
        if row.get("property_id_pseudo") != self.property_id_pseudo:
            raise ValueError("PROPERTY_SCOPE_MISMATCH")
        generated = datetime.now(timezone.utc)
        prediction_id = stable_id(self.model_version, self.property_id_pseudo, row.get("observation_cutoff_utc"), row.get("feature_row_id"))
        if self.model is None or self.encoder is None or self.training_status not in {"TRAINED", "VALIDATED"}:
            return NextActionPredictionV1(
                property_id_pseudo=self.property_id_pseudo, prediction_id=prediction_id,
                observation_cutoff_utc=row["observation_cutoff_utc"], prediction_decision=PredictionDecision.ABSTAIN,
                model_version=self.model_version, feature_version=self.feature_version,
                generated_at=generated, abstention_reason="MODEL_NOT_READY",
            )
        if all(row.get(field) is not None for field in (
            "target_next_device_id_pseudo", "target_next_device_type",
            "target_next_capability", "target_next_normalized_action",
        )):
            observed_identity = target_identity(row)
            if observed_identity not in self.target_mapping:
                return NextActionPredictionV1(
                    property_id_pseudo=self.property_id_pseudo, prediction_id=prediction_id,
                    observation_cutoff_utc=row["observation_cutoff_utc"], class_rank=1,
                    prediction_decision=PredictionDecision.ABSTAIN, model_version=self.model_version,
                    feature_version=self.feature_version, generated_at=generated,
                    abstention_reason="UNSUPPORTED_ACTION",
                )
        probabilities = self.predict_proba([row])[0]
        labels = [label for label, _ in sorted(self.target_mapping.items(), key=lambda item: item[1])]
        best_index = max(range(len(probabilities)), key=probabilities.__getitem__)
        score = float(probabilities[best_index])
        threshold = self.abstention_policy.get("threshold")
        if threshold is None or score < float(threshold):
            return NextActionPredictionV1(
                property_id_pseudo=self.property_id_pseudo, prediction_id=prediction_id,
                observation_cutoff_utc=row["observation_cutoff_utc"], class_rank=1,
                model_score=score, calibrated_probability=None,
                prediction_decision=PredictionDecision.ABSTAIN, model_version=self.model_version,
                feature_version=self.feature_version, generated_at=generated,
                abstention_reason="LOW_CONFIDENCE",
            )
        identity = parse_primary_action_identity(labels[best_index])
        action = PredictedAction(
            device_id_pseudo=identity.device_id_pseudo, device_type=identity.device_type,
            capability=identity.capability, normalized_action=identity.normalized_action,
            normalized_value=None,
        )
        expected = None
        if timing_estimator is not None:
            expected = timing_estimator.predict([row])[0]
        return NextActionPredictionV1(
            property_id_pseudo=self.property_id_pseudo, prediction_id=prediction_id,
            observation_cutoff_utc=row["observation_cutoff_utc"], predicted_action=action,
            class_rank=1, model_score=score, calibrated_probability=None,
            prediction_decision=PredictionDecision.PREDICT, expected_minutes_until_action=expected,
            timing_error_window="NOT_CALIBRATED" if expected is not None else None,
            model_version=self.model_version, feature_version=self.feature_version,
            generated_at=generated,
        )

    def predict_hierarchical_one(
        self, row: Mapping[str, object], *, parameter_estimators: Mapping[str, object] | None = None,
        timing_estimator: object | None = None,
    ):
        """Return the R5.1 hierarchical contract without coupling components."""
        from casahost_ml.models.contracts import ParameterPrediction, PredictionDecision, TimingPrediction
        from casahost_ml.models.hierarchical import build_hierarchical_abstention, compose_hierarchical_prediction
        from casahost_ml.models.taxonomy import TARGET_TAXONOMY_VERSION, primary_action_identity, parameter_semantics

        if row.get("property_id_pseudo") != self.property_id_pseudo:
            raise ValueError("PROPERTY_SCOPE_MISMATCH")
        if self.model is None or self.encoder is None or self.training_status not in {"TRAINED", "VALIDATED"}:
            return build_hierarchical_abstention(
                property_id_pseudo=self.property_id_pseudo,
                observation_cutoff_utc=row["observation_cutoff_utc"],
                feature_row_id=str(row.get("feature_row_id")),
                feature_version=self.feature_version,
            )
        base = self.predict_one(row, timing_estimator=timing_estimator)
        if base.predicted_action is None or base.prediction_decision is not PredictionDecision.PREDICT:
            return build_hierarchical_abstention(
                property_id_pseudo=self.property_id_pseudo,
                observation_cutoff_utc=row["observation_cutoff_utc"],
                feature_row_id=str(row.get("feature_row_id")),
                feature_version=self.feature_version,
                reason=base.abstention_reason or "ACTION_ABSTAINED",
            )
        action_identity = "|".join((base.predicted_action.device_id_pseudo, base.predicted_action.device_type,
                                     base.predicted_action.capability, base.predicted_action.normalized_action))
        parameter = None
        estimator = (parameter_estimators or {}).get(action_identity)
        if estimator is not None:
            parameter_result = estimator.predict(property_id_pseudo=self.property_id_pseudo, action_identity=action_identity)
            parameter = ParameterPrediction(
                parameter_semantics=parameter_result.get("parameter_semantics", parameter_semantics(base.predicted_action.capability).value),
                value=parameter_result.get("value"),
                decision=PredictionDecision.PREDICT if parameter_result.get("status") == "PREDICT" else PredictionDecision.ABSTAIN,
                abstention_reason=parameter_result.get("reason"),
            )
        timing = None
        if base.expected_minutes_until_action is not None:
            timing = TimingPrediction(
                minutes_until_next_action=base.expected_minutes_until_action,
                error_window=base.timing_error_window,
                decision=PredictionDecision.PREDICT,
                model_version=getattr(timing_estimator, "model_version", None),
            )
        return compose_hierarchical_prediction(
            property_id_pseudo=self.property_id_pseudo, row=row,
            action=base.predicted_action, parameter=parameter, timing=timing,
            decision=PredictionDecision.PREDICT,
            model_versions={"action_ranker": self.model_version},
        )

    def metadata(self) -> dict:
        mapping_checksum = hashlib.sha256(json.dumps(self.target_mapping, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        return {
            "property_id_pseudo": self.property_id_pseudo, "model_family": "NEXT_ACTION",
            "model_version": self.model_version, "model_component": "NextActionRankerV1",
            "feature_version": self.feature_version, "algorithm": "XGBClassifier",
            "random_seed": self.random_seed, "feature_names": list(FEATURE_NAMES),
            "target_mapping": self.target_mapping, "target_mapping_checksum": mapping_checksum,
            "target_taxonomy_version": TARGET_TAXONOMY_VERSION,
            "target_identity_definition": "device_id_pseudo|device_type|capability|normalized_action",
            "abstention_policy": self.abstention_policy,
            "training_status": self.training_status,
            "supported_action_domain": self.supported_action_domain,
            "readiness_policy_version": "NEXT_ACTION_MODEL_READINESS_V1_OPEN_SET",
            "xgboost_version": _package_version("xgboost"),
            "sklearn_version": _package_version("scikit-learn"),
        }
