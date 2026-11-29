package com.casahost.backend.ai;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class AssistantLanguagePolicyTest {
    @Test
    void distinguishesArabicScriptFromMoroccanDarijaWithoutPhraseRouting() {
        assertEquals("ARABIC", AssistantLanguagePolicy.detect("ما هي الغرف الموجودة في هذا المنزل؟"));
        assertEquals("DARIJA_ARABIC", AssistantLanguagePolicy.detect("شنو هما البيوت اللي كاينين فهاد الدار؟"));
    }

    @Test
    void preservesLatinArabiziStyleWhenProviderMetadataIsWrong() {
        assertEquals("DARIJA_LATIN", AssistantLanguagePolicy.requestLanguage(
                "chno huma lbyout li kaynin f had dar?", "ENGLISH"));
    }

    @Test
    void detectsFrenchWhenProviderMetadataIsWrong() {
        assertEquals("FRENCH", AssistantLanguagePolicy.requestLanguage(
                "Quelles pièces sont disponibles dans cette propriété ?", "ENGLISH"));
    }

    @Test
    void fallsBackToProviderMetadataOnlyWhenInputIsUnknown() {
        assertEquals("FRENCH", AssistantLanguagePolicy.requestLanguage("123", "FRENCH"));
        assertEquals("ENGLISH", AssistantLanguagePolicy.requestLanguage("", "UNKNOWN"));
    }

    @Test
    void rejectsProviderEnglishClarificationForArabicOwner() {
        assertEquals("حدد الغرفة أو الجهاز من فضلك.", AssistantLanguagePolicy.ownerText(
                "Please specify the room.", "ARABIC", "حدد الغرفة أو الجهاز من فضلك."));
    }
}
