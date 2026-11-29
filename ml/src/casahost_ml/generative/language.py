from __future__ import annotations

import re

from .schemas import LanguageProfileV1


# Small, explicit lexical signals are intentionally preferred to a black-box
# script heuristic.  This is a foundation classifier, not a claim of broad
# linguistic accuracy.
_DARIJA_LATIN = {
    "wach", "wesh", "chno", "chouf", "chof", "tfi", "tfih", "daw", "dyal",
    "bit", "n3as", "salon", "bghit", "bghi", "lia", "3lach", "9tr7ti", "qtr7ti",
    "sed", "sedd", "rideau", "clim", "khddam", "cha3el", "shaal", "ghdda", "dlil",
    "nhar", "kol", "m3a", "had", "li", "3ndi", "3and", "n9der", "nqdr", "bla", "3tini", "3la", "ddar", "w", "hada", "cha3la", "kayna", "kayn", "chi",
}
_FRENCH = {
    "le", "la", "les", "un", "une", "des", "dans", "pour", "avec", "et", "ou",
    "schedule", "schedules", "créer", "creer", "scène", "scene", "chambre", "salon",
    "climatiseur", "clim", "programme", "programmes", "programmation", "programmations", "actives", "éteins", "eteins", "allume", "allumée", "lumière", "lumiere", "appareils", "scène", "scènes", "suggestion", "suggestions", "smart", "voir", "résumé", "resume", "propriété", "donnez", "pourquoi", "proposé", "propose", "proposes", "horaire", "cet", "ouverte", "quelles", "sont", "disponibles", "avez-vous", "proposition",
}
_ENGLISH = {
    "hello", "can", "you", "help", "what", "which", "is", "the", "light", "bedroom", "turn", "off", "on", "show",
    "schedule", "schedules", "create", "scene", "scenes", "why", "suggested", "suggestions", "please", "home", "do", "i", "have", "give", "summary", "property", "my",
}
_ARABIC_DARIJA = {
    "واش", "الضو", "ديا", "ديال", "بيت", "النعاس", "شاعل", "طفي", "ليا", "الصالون", "عطيني", "ملخص", "الدار", "كاين",
    "سد", "الريدو", "للنص", "شنو", "عندي", "بغيـت", "بغيت", "علاش", "اقترحتي",
    "هاد", "البرنامج", "دير", "كل", "ليلة", "غدا", "خدام", "كليما", "الغرفة",
}
_ARABIC_SCRIPT = re.compile(r"[\u0600-\u06ff]")


def _tokens(text: str) -> set[str]:
    return {token.lower() for token in re.findall(r"[\wÀ-ÿ']+", text, flags=re.UNICODE)}


def detect_language(text: str) -> LanguageProfileV1:
    """Detect the supported conversation style without equating Latin with English."""
    stripped = text.strip()
    if not stripped:
        return LanguageProfileV1.UNKNOWN
    tokens = _tokens(stripped)
    has_arabic_script = bool(_ARABIC_SCRIPT.search(stripped))
    darija_latin_score = len(tokens & _DARIJA_LATIN)
    # Use token equality for Arabic markers so standard Arabic "الضوء" does
    # not accidentally match the Darija token "الضو" as a substring.
    darija_arabic_score = len(tokens & _ARABIC_DARIJA)
    french_score = len(tokens & _FRENCH)
    english_score = len(tokens & _ENGLISH)
    if has_arabic_script:
        return LanguageProfileV1.DARIJA_ARABIC if darija_arabic_score else LanguageProfileV1.ARABIC
    # Common words such as "salon" overlap with French.  Require at least
    # two French markers before calling a Latin Darija turn code-switched.
    if darija_latin_score >= 2 and french_score >= 2:
        return LanguageProfileV1.DARIJA_MIXED_FRENCH
    if darija_latin_score >= 2:
        return LanguageProfileV1.DARIJA_LATIN
    if french_score > english_score and french_score >= 2:
        return LanguageProfileV1.FRENCH
    if english_score >= 2:
        return LanguageProfileV1.ENGLISH
    return LanguageProfileV1.UNKNOWN


def response_language(profile: LanguageProfileV1, explicit: str = "AUTO") -> LanguageProfileV1:
    """Apply the future preference contract without adding a settings UI."""
    preference = explicit.upper()
    if preference == "DARIJA":
        return LanguageProfileV1.DARIJA_LATIN if profile == LanguageProfileV1.DARIJA_LATIN else LanguageProfileV1.DARIJA_ARABIC
    if preference == "ARABIC":
        return LanguageProfileV1.ARABIC
    if preference == "FRENCH":
        return LanguageProfileV1.FRENCH
    if preference == "ENGLISH":
        return LanguageProfileV1.ENGLISH
    return profile if profile != LanguageProfileV1.UNKNOWN else LanguageProfileV1.ENGLISH


__all__ = ["detect_language", "response_language"]
