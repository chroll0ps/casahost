"""Grounded, deterministic recommendation explanation rendering (R15.4).

The renderer accepts only the versioned evidence projection.  It never sees
model artifacts, scores, prompts, or operational entities, and it deliberately
uses observational language rather than causal or energy-saving claims.
"""

from __future__ import annotations

from typing import Any

from .schemas import LanguageProfileV1, RecommendationExplanationEvidenceV1


POLICY_VERSION = "recommendation_explanation_policy_v1"

_SAFE_FACTORS = {
    "repeated_behavior", "repeated_action", "multiple_days", "similar_time",
    "no_equivalent_schedule", "current_no_equivalent_schedule", "deterministic_timing",
    "observed_behavior", "stable_behavior", "routine_persistence",
    "observed_on_n_days", "usually_around_local_time",
}
_FORBIDDEN = (
    "confidence", "probability", "score", "shap", "mlflow", "artifact",
    "feature vector", "feature_vector", "energy", "savings", "saving", "kwh",
    "always", "every day", "you prefer", "you want", "you need",
)


def validate_explanation_data(data: Any) -> RecommendationExplanationEvidenceV1:
    """Validate and normalize a Spring tool projection before presentation."""
    evidence = RecommendationExplanationEvidenceV1.from_tool_data(data)
    # A successful explanation must contain either an approved observation or
    # an explicit limitation.  Empty evidence is not something the LLM may fill.
    if not evidence.observed_behavior_summary and not evidence.evidence_factors and not evidence.limitations:
        raise ValueError("EXPLANATION_EVIDENCE_MISSING")
    for factor in evidence.evidence_factors:
        normalized = factor.casefold().strip().replace("-", "_").replace(" ", "_")
        if normalized not in _SAFE_FACTORS:
            raise ValueError("EXPLANATION_FACTOR_UNSUPPORTED")
    haystack = " ".join([
        evidence.observed_behavior_summary or "", evidence.local_time_window or "",
        *evidence.evidence_factors, *evidence.limitations,
    ]).casefold()
    if any(term in haystack for term in _FORBIDDEN):
        raise ValueError("EXPLANATION_EVIDENCE_UNSAFE")
    return evidence


def _has(evidence: RecommendationExplanationEvidenceV1, *names: str) -> bool:
    factors = {item.casefold().strip().replace("-", "_").replace(" ", "_") for item in evidence.evidence_factors}
    return any(name in factors for name in names)


def _count_phrase(evidence: RecommendationExplanationEvidenceV1, language: LanguageProfileV1) -> str:
    count = evidence.distinct_day_count
    if count is not None and count >= 2:
        if language == LanguageProfileV1.DARIJA_ARABIC:
            return f"فـ {count} أيام مختلفين"
        if language in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH}:
            return f"f {count} dyal l-iyam mkhtalfin"
        if language == LanguageProfileV1.FRENCH:
            return f"sur {count} jours différents"
        if language == LanguageProfileV1.ARABIC:
            return f"خلال {count} أيام مختلفة"
        return f"on {count} different days"
    if language == LanguageProfileV1.DARIJA_ARABIC:
        return "فعدة أيام مختلفين"
    if language in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH}:
        return "f bzaf dyal l-iyam mkhtalfin"
    if language == LanguageProfileV1.FRENCH:
        return "sur plusieurs jours différents"
    if language == LanguageProfileV1.ARABIC:
        return "خلال أيام مختلفة"
    return "on several different days"


def _timing_phrase(evidence: RecommendationExplanationEvidenceV1, language: LanguageProfileV1) -> str:
    time = evidence.local_time_window
    if not time:
        return ""
    if language == LanguageProfileV1.DARIJA_ARABIC:
        return f" تقريباً فـ {time}"
    if language in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH}:
        return f" ta9riban f {time}"
    if language == LanguageProfileV1.FRENCH:
        return f" vers {time}"
    if language == LanguageProfileV1.ARABIC:
        return f" تقريباً عند {time}"
    return f" around {time}"


def _not_ready(evidence: RecommendationExplanationEvidenceV1) -> bool:
    return str(evidence.data_readiness or "").upper() in {"NOT_READY", "DATA_NOT_READY", "INSUFFICIENT_DATA"} or str(evidence.decision_outcome or "").upper() in {"ABSTAIN", "SUPPRESS"}


def render_explanation(evidence: RecommendationExplanationEvidenceV1, language: LanguageProfileV1) -> str:
    """Render an Owner-language explanation using evidence only."""
    if _not_ready(evidence):
        return {
            LanguageProfileV1.DARIJA_ARABIC: "مازال ما تجمعاتش معطيات كافية ومتناسقة باش نفسر هاد الاقتراح.",
            LanguageProfileV1.DARIJA_LATIN: "Mazal ma tjm3atch ma3طiyat kafya w mtansa9a bach نشرح had l'iqtira7.",
            LanguageProfileV1.DARIJA_MIXED_FRENCH: "Mazal ma kaynach données kافية باش نفسر هاد la proposition.",
            LanguageProfileV1.ARABIC: "لا توجد بعد معلومات كافية ومتسقة لشرح هذا الاقتراح.",
            LanguageProfileV1.FRENCH: "CASAHOST n’a pas encore assez d’informations cohérentes pour expliquer cette suggestion.",
            LanguageProfileV1.ENGLISH: "CASAHOST does not yet have enough consistent information to explain this suggestion.",
        }.get(language, "CASAHOST does not yet have enough consistent information to explain this suggestion.")

    summary = evidence.observed_behavior_summary
    timing = _timing_phrase(evidence, language)
    days = _count_phrase(evidence, language) if evidence.distinct_day_count is not None or _has(evidence, "multiple_days", "observed_on_n_days") else ""
    no_schedule = str(evidence.existing_schedule_status or "").upper() in {"NONE", "NOT_FOUND", "NO_EQUIVALENT", "NO_EQUIVALENT_SCHEDULE", "ABSENT"} or _has(evidence, "no_equivalent_schedule", "current_no_equivalent_schedule")

    if language == LanguageProfileV1.DARIJA_ARABIC:
        lead = "اقترحت عليك هاد الـschedule حيث CASAHOST لاحظ باللي "
        if summary:
            text = lead + summary
        else:
            text = lead + "كاين سلوك متكرر"
        if days:
            text += " " + days
        if timing:
            text += timing
        if no_schedule:
            text += "، وما كاينش دابا schedule مشابه"
        return text + "."
    if language in {LanguageProfileV1.DARIJA_LATIN, LanguageProfileV1.DARIJA_MIXED_FRENCH}:
        lead = "9tr7t 3lik had schedule 7it CASAHOST la7ed belli "
        text = lead + (summary or "kayna wa7d l3ada mt3awda")
        if days:
            text += " " + days
        if timing:
            text += timing
        if no_schedule:
            text += ", w ma kaynch daba schedule mchabah"
        return text + "."
    if language == LanguageProfileV1.FRENCH:
        text = "J’ai proposé cette suggestion parce que CASAHOST a observé " + (summary or "un comportement répété")
        if days:
            text += " " + days
        if timing:
            text += timing
        if no_schedule:
            text += ", et aucun horaire équivalent n’est actuellement actif"
        return text + "."
    if language == LanguageProfileV1.ARABIC:
        text = "اقترحت هذا الجدول لأن CASAHOST لاحظ " + (summary or "سلوكاً متكرراً")
        if days:
            text += " " + days
        if timing:
            text += timing
        if no_schedule:
            text += "، ولا يوجد حالياً جدول مشابه نشط"
        return text + "."
    if language == LanguageProfileV1.ENGLISH:
        text = "I suggested this schedule because CASAHOST observed " + (summary or "a repeated behavior")
        if days:
            text += " " + days
        if timing:
            text += timing
        if no_schedule:
            text += ", and no equivalent schedule is currently active"
        return text + "."
    return "CASAHOST can explain this suggestion only from its authorized observations."


__all__ = ["POLICY_VERSION", "render_explanation", "validate_explanation_data"]
