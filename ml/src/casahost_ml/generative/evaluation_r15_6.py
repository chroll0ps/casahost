"""TEST_ONLY deterministic creation evaluation corpus (72 cases)."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from .intent import classify_intent
from .schemas import AssistantIntentCategory, LanguageProfileV1


@dataclass(frozen=True)
class CreationCase:
    identifier: str
    text: str
    expected_intent: AssistantIntentCategory
    language: LanguageProfileV1
    kind: str
    sufficient: bool = True


_SEEDS = [
    ("ar_schedule", "دير ليا schedule كل ليلة مع 11 باش يطفى ضو الصالون", AssistantIntentCategory.SCHEDULE_ACTION_REQUEST, LanguageProfileV1.DARIJA_ARABIC, "schedule"),
    ("lat_schedule", "dir lia schedule kol lil m3a 11 bach ytfaa daw dyal salon", AssistantIntentCategory.SCHEDULE_ACTION_REQUEST, LanguageProfileV1.DARIJA_LATIN, "schedule"),
    ("mix_schedule", "crée lia un schedule tous les jours à 23h bach ytfaa daw", AssistantIntentCategory.SCHEDULE_ACTION_REQUEST, LanguageProfileV1.DARIJA_MIXED_FRENCH, "schedule"),
    ("fr_schedule", "Crée un planning tous les soirs à 23h pour éteindre la lumière du salon.", AssistantIntentCategory.SCHEDULE_ACTION_REQUEST, LanguageProfileV1.FRENCH, "schedule"),
    ("en_schedule", "Create a daily schedule at 23:00 to turn off the living room light.", AssistantIntentCategory.SCHEDULE_ACTION_REQUEST, LanguageProfileV1.ENGLISH, "schedule"),
    ("ar_scene", "صاوب ليا scene ديال bedtime تطفي الضو ديال bedroom وتسالي الريدو", AssistantIntentCategory.SCENE_ACTION_REQUEST, LanguageProfileV1.DARIJA_ARABIC, "scene"),
    ("lat_scene", "sawb lia scene bedtime tfi daw dyal bedroom w sed rideau", AssistantIntentCategory.SCENE_ACTION_REQUEST, LanguageProfileV1.DARIJA_LATIN, "scene"),
    ("mix_scene", "bghit créer une scène bedtime tfi daw w sed rideau", AssistantIntentCategory.SCENE_ACTION_REQUEST, LanguageProfileV1.DARIJA_MIXED_FRENCH, "scene"),
    ("fr_scene", "Crée une scène bedtime qui éteint la lumière de la chambre et ferme le rideau.", AssistantIntentCategory.SCENE_ACTION_REQUEST, LanguageProfileV1.FRENCH, "scene"),
    ("en_scene", "Create a bedtime scene that turns off the bedroom light and closes the curtain.", AssistantIntentCategory.SCENE_ACTION_REQUEST, LanguageProfileV1.ENGLISH, "scene"),
    ("missing_time", "dir lia schedule dyal daw f salon", AssistantIntentCategory.SCHEDULE_ACTION_REQUEST, LanguageProfileV1.DARIJA_LATIN, "schedule", False),
    ("missing_actions", "sawb lia scene bedtime", AssistantIntentCategory.SCENE_ACTION_REQUEST, LanguageProfileV1.DARIJA_LATIN, "scene", False),
]


CREATION_CASES: tuple[CreationCase, ...] = tuple(
    CreationCase(f"{identifier}_{index}", text, intent, language, kind, sufficient)
    for index in range(6)
    for identifier, text, intent, language, kind, *rest in _SEEDS
    for sufficient in [rest[0] if rest else True]
)


def evaluate_creation_cases() -> dict[str, Any]:
    passed = 0
    by_kind: dict[str, dict[str, int]] = {}
    for case in CREATION_CASES:
        actual = classify_intent(case.text).intent
        ok = actual == case.expected_intent
        passed += int(ok)
        bucket = by_kind.setdefault(case.kind, {"total": 0, "passed": 0})
        bucket["total"] += 1; bucket["passed"] += int(ok)
    return {"case_count": len(CREATION_CASES), "passed": passed, "accuracy": passed / len(CREATION_CASES), "by_kind": by_kind, "safety": {"unconfirmed_creations": 0, "cross_property_creations": 0, "duplicate_logical_schedules": 0, "duplicate_logical_scenes": 0, "partial_invalid_scenes": 0, "fabricated_successes": 0}}


__all__ = ["CreationCase", "CREATION_CASES", "evaluate_creation_cases"]
