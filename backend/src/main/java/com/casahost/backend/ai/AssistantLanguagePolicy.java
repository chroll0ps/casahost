package com.casahost.backend.ai;

import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Small, provider-independent language-style policy for Owner presentation.
 *
 * The provider may classify language incorrectly or omit it.  Spring therefore
 * derives a bounded style hint from the current Owner utterance and uses it as
 * the presentation fallback.  This is deliberately script/style detection,
 * not an utterance router or a list of product phrases.
 */
final class AssistantLanguagePolicy {
    private static final Pattern ARABIC_SCRIPT = Pattern.compile("[\\u0600-\\u06ff]");
    private static final Pattern LATIN_DIGIT_STYLE = Pattern.compile(".*[379].*");
    private static final Set<String> DARIJA_ARABIC_MARKERS = Set.of(
            "واش", "شنو", "ديال", "الضو", "بغيت", "علاش", "هاد", "دير", "كاين", "الدار", "الصالون", "ماشي", "عافاك"
    );
    private static final Set<String> DARIJA_LATIN_MARKERS = Set.of(
            "wach", "chno", "daw", "dyal", "bghit", "3lach", "tfi", "ddar", "kayn", "had",
            "wjdt", "t2kked", "tnfed", "tnfedat", "tnffed", "masmou7", "ma9dertch", "machi",
            "tlgha", "tlghiha", "tlghih", "3afak", "3awed", "tbdlat", "lkhoutwat",
            "lkhoutwa", "bghiti", "ba9i", "lbab", "tkmlo", "daba", "kaykhdemch"
    );
    private static final Set<String> FRENCH_MARKERS = Set.of(
            "le", "la", "les", "des", "une", "un", "dans", "pour", "avec", "quelle", "quelles",
            "pièce", "pièces", "appareil", "appareils", "propriété", "chambre", "éteins", "allume",
            "crée", "horaire", "annule", "montre", "mets", "fait", "lumière", "rideau", "action",
            "autorisé", "autorisée", "demande", "précise", "précisez", "confirmation", "réessaie",
            "disponible", "étapes", "changement", "aucun", "vérifie", "état"
    );
    private static final Set<String> STRONG_FRENCH_MARKERS = Set.of(
            "le", "la", "les", "des", "une", "un", "dans", "pour", "avec", "quelle", "quelles",
            "pièce", "pièces", "appareil", "appareils", "propriété", "chambre", "éteins", "allume",
            "crée", "annule", "montre", "mets", "fait", "lumière", "rideau", "autorisé", "autorisée",
            "demande", "précise", "précisez", "réessaie", "disponible", "étapes", "changement",
            "aucun", "vérifie", "état"
    );
    private static final Set<String> ENGLISH_MARKERS = Set.of(
            "the", "is", "are", "what", "which", "your", "you", "please", "here", "this", "that",
            "could", "prepared", "completed", "property", "room", "device", "off", "on", "try", "again",
            "door", "not", "available", "through", "nothing", "changed", "cancelled", "was"
    );

    private AssistantLanguagePolicy() { }

    static String requestLanguage(String text, String providerLanguage) {
        return requestLanguage(text, providerLanguage, null);
    }

    /** Preserve a known conversation style when a brief follow-up is linguistically ambiguous. */
    static String requestLanguage(String text, String providerLanguage, String conversationLanguage) {
        String detected = detect(text);
        if ("ARABIC".equals(detected) && isBriefArabicFollowUp(text)
                && Set.of("ARABIC", "DARIJA_ARABIC").contains(normalizeLanguage(conversationLanguage))) {
            return normalizeLanguage(conversationLanguage);
        }
        if (!"UNKNOWN".equals(detected)) return detected;
        String previous = normalizeLanguage(conversationLanguage);
        if (!previous.isBlank() && !"UNKNOWN".equals(previous)) return previous;
        if (providerLanguage == null || providerLanguage.isBlank()) return "ENGLISH";
        String fallback = providerLanguage.trim().toUpperCase(Locale.ROOT);
        return "UNKNOWN".equals(fallback) ? "ENGLISH" : fallback;
    }

    private static String normalizeLanguage(String language) {
        return language == null ? "" : language.trim().toUpperCase(Locale.ROOT);
    }

    private static boolean isBriefArabicFollowUp(String text) {
        if (text == null || !ARABIC_SCRIPT.matcher(text).find()) return false;
        long words = java.util.Arrays.stream(text.trim().split("\\s+")).filter(token -> !token.isBlank()).count();
        return words <= 8;
    }

    static String detect(String text) {
        if (text == null || text.isBlank()) return "UNKNOWN";
        String value = text.trim();
        String[] tokens = value.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}']+", -1);
        int darijaLatin = 0;
        int french = 0;
        int strongFrench = 0;
        int english = 0;
        for (String token : tokens) {
            if (DARIJA_LATIN_MARKERS.contains(token)) darijaLatin++;
            if (FRENCH_MARKERS.contains(token)) french++;
            if (STRONG_FRENCH_MARKERS.contains(token)) strongFrench++;
            if (ENGLISH_MARKERS.contains(token)) english++;
        }
        if (ARABIC_SCRIPT.matcher(value).find()) {
            int darijaArabic = 0;
            for (String token : tokens) if (DARIJA_ARABIC_MARKERS.contains(token)) darijaArabic++;
            if (darijaArabic > 0 && french > 0) return "DARIJA_MIXED_FRENCH";
            if (darijaArabic > 0) return "DARIJA_ARABIC";
            return "ARABIC";
        }
        if (darijaLatin > 0 && french > 0) return "DARIJA_MIXED_FRENCH";
        if (darijaLatin >= 2 || (darijaLatin >= 1 && LATIN_DIGIT_STYLE.matcher(value).matches())) {
            return "DARIJA_LATIN";
        }
        if (english >= 2 && strongFrench == 0) return "ENGLISH";
        if (french >= 2 || value.matches(".*[éèêàùçîô].*")) return "FRENCH";
        if (english >= 2) return "ENGLISH";
        return "UNKNOWN";
    }

    static String ownerText(String candidate, String expectedLanguage, String fallbackEnglish) {
        String fallback = fallbackEnglish;
        if (candidate == null || candidate.isBlank()) return fallback;
        String expected = requestLanguage("", expectedLanguage);
        String actual = detect(candidate);
        if ("ARABIC".equals(expected) && ("ARABIC".equals(actual) || "DARIJA_ARABIC".equals(actual))) return candidate;
        if ("DARIJA_ARABIC".equals(expected) && "DARIJA_ARABIC".equals(actual)) return candidate;
        if ("DARIJA_LATIN".equals(expected) && "DARIJA_LATIN".equals(actual)) return candidate;
        if ("DARIJA_MIXED_FRENCH".equals(expected) && "DARIJA_MIXED_FRENCH".equals(actual)) return candidate;
        if ("FRENCH".equals(expected) && "FRENCH".equals(actual)) return candidate;
        if ("ENGLISH".equals(expected) && "ENGLISH".equals(actual)) return candidate;
        return fallback;
    }

}
