package com.casahost.backend.ai;

import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

class OwnerAssistantLanguageRenderingTest {
    private static final Map<String, String> MESSAGES = new LinkedHashMap<>();
    static {
        MESSAGES.put("success", "The authorized device action was completed through CASAHOST.");
        MESSAGES.put("clarification", "Please clarify the room or device.");
        MESSAGES.put("missing_context", "Please specify the room and device.");
        MESSAGES.put("contextual_target_failure", "I could not resolve one authorized device.");
        MESSAGES.put("blocked", "Door unlocking is not available through CasaHost Assistant.");
        MESSAGES.put("confirmation", "I prepared this action for your confirmation.");
        MESSAGES.put("cancellation", "Cancelled. Nothing was changed.");
        MESSAGES.put("error", "I could not prepare that safely. Please clarify the request.");
        MESSAGES.put("unrecognized", "I could not understand that request. Please rephrase it or add a detail.");
        MESSAGES.put("device_confirmation", "Your device request was accepted.");
        MESSAGES.put("schedule_success", "Your schedule was created.");
        MESSAGES.put("schedule_failure", "I could not complete that schedule.");
        MESSAGES.put("scene_success", "Your scene was created. It was not run.");
        MESSAGES.put("scene_failure", "I could not complete that scene.");
        MESSAGES.put("workflow_success", "The requested workflow completed.");
        MESSAGES.put("workflow_failure", "The workflow stopped before all requested steps were completed.");
        MESSAGES.put("mixed_confirmation", "I prepared this combined plan for your confirmation.");
        MESSAGES.put("mixed_success", "The combined plan completed.");
        MESSAGES.put("mixed_failure", "The combined plan stopped before all requested steps were completed.");
        MESSAGES.put("operation_disabled", "This operation is not enabled.");
        MESSAGES.put("device_ambiguous", "I could not resolve a unique authorized device for that request. Please be more specific.");
        MESSAGES.put("schedule_clarification", "What local time should this schedule use?");
        MESSAGES.put("scene_clarification", "One or more scene actions could not be resolved. Please clarify the device.");
    }

    @Test
    void ownerVisibleFallbacksPreserveAllSixSupportedLanguageStyles() {
        Map<String, String> expectedDetection = Map.of(
                "ENGLISH", "ENGLISH",
                "FRENCH", "FRENCH",
                "ARABIC", "ARABIC",
                "DARIJA_ARABIC", "DARIJA_ARABIC",
                "DARIJA_LATIN", "DARIJA_LATIN",
                "DARIJA_MIXED_FRENCH", "DARIJA_MIXED_FRENCH");

        for (String language : expectedDetection.keySet()) {
            for (Map.Entry<String, String> response : MESSAGES.entrySet()) {
                String visible = OwnerAssistantController.localized(language, response.getValue());
                assertFalse(visible.isBlank(), language + " " + response.getKey());
                assertEquals(expectedDetection.get(language), AssistantLanguagePolicy.detect(visible),
                        language + " " + response.getKey() + " visible=" + visible);
            }
        }
    }

    @Test
    void safeRuntimeFailuresAreLocalizedInsteadOfFallingBackToEnglish() {
        String english = "I could not prepare that safely. Please clarify the request.";
        String[] nonEnglish = {"FRENCH", "ARABIC", "DARIJA_ARABIC", "DARIJA_LATIN", "DARIJA_MIXED_FRENCH"};
        for (String language : nonEnglish) {
            String visible = OwnerAssistantController.localized(language, english);
            org.junit.jupiter.api.Assertions.assertNotEquals(english, visible, language);
        }
    }

    @Test
    void contextualFallbackAndClarificationUseTheSharedLanguageRenderer() {
        Map<String, String> expectedDetection = Map.of(
                "ENGLISH", "ENGLISH",
                "FRENCH", "FRENCH",
                "ARABIC", "ARABIC",
                "DARIJA_ARABIC", "DARIJA_ARABIC",
                "DARIJA_LATIN", "DARIJA_LATIN",
                "DARIJA_MIXED_FRENCH", "DARIJA_MIXED_FRENCH");
        String genericEnglishProposalFailure = "I could not resolve one authorized device.";

        for (Map.Entry<String, String> expected : expectedDetection.entrySet()) {
            String language = expected.getKey();
            String localizedFallback = OwnerAssistantController.localized(language, genericEnglishProposalFailure);
            String visible = AssistantLanguagePolicy.ownerText(
                    genericEnglishProposalFailure, language, localizedFallback);

            assertEquals(expected.getValue(), AssistantLanguagePolicy.detect(visible), language);
            assertEquals(expected.getValue(), AssistantLanguagePolicy.detect(
                    OwnerAssistantController.localized(language, "Please clarify the room or device.")), language);
            assertEquals(expected.getValue(), AssistantLanguagePolicy.detect(
                    OwnerAssistantController.localized(language, "Please specify the room and device.")), language);
            assertEquals(expected.getValue(), AssistantLanguagePolicy.detect(
                    OwnerAssistantController.localized(language,
                            "I could not map that request to a supported CASAHOST capability.")), language);
            assertEquals(expected.getValue(), AssistantLanguagePolicy.detect(
                    OwnerAssistantController.unrecognizedSemanticIntent(language).message()), language);
            assertEquals(expected.getValue(), AssistantLanguagePolicy.detect(
                    OwnerAssistantController.localized(language,
                            "I could not prepare that safely. Please clarify the request.")), language);
            assertFalse(visible.matches("(?is).*(DTO|API|SSE|MQTT|DeviceCommand|payload|statePayload|operationalState|tenant|IDOR|backend|frontend).*"), language);
        }
    }

    @Test
    void unknownSemanticIntentIsClarificationRatherThanUnsupportedCapability() {
        OwnerAssistantController.Presentation response = OwnerAssistantController.unrecognizedSemanticIntent("FRENCH");

        assertEquals("CLARIFICATION", response.type());
        assertEquals("UNRECOGNIZED_SEMANTIC_INTENT", response.metadata().get("reason"));
        assertEquals("FRENCH", AssistantLanguagePolicy.detect(response.message()));
        assertFalse("UNSUPPORTED_CAPABILITY".equals(response.metadata().get("reason")));
    }

    @Test
    void unsupportedCapabilityRequiresCanonicalPostResolutionCapabilityOutcome() {
        assertEquals(true, OwnerAssistantController.isGenuineUnsupportedCapability(
                new AssistantToolDtos.DeviceActionProposalEnvelope("r15.5", "BLOCKED", null, java.util.List.of(), "CAPABILITY_NOT_SUPPORTED")));
        assertEquals(false, OwnerAssistantController.isGenuineUnsupportedCapability(
                new AssistantToolDtos.DeviceActionProposalEnvelope("r15.5", "BLOCKED", null, java.util.List.of(), "CAPABILITY_NOT_AUTHORIZED")));
        assertEquals(false, OwnerAssistantController.isGenuineUnsupportedCapability(
                new AssistantToolDtos.DeviceActionProposalEnvelope("r15.5", "AMBIGUOUS", null, java.util.List.of("Light A", "Light B"), "More than one device matches")));
        assertEquals(false, OwnerAssistantController.isGenuineUnsupportedCapability(
                new AssistantToolDtos.DeviceActionProposalEnvelope("r15.5", "NOT_FOUND", null, java.util.List.of(), "Device not found")));
        OwnerAssistantController.Presentation response = OwnerAssistantController.unsupportedCapability("ENGLISH");
        assertEquals("SAFE_ERROR", response.type());
        assertEquals("UNSUPPORTED_CAPABILITY", response.metadata().get("reason"));
        assertEquals("I could not map that request to a supported CASAHOST capability.", response.message());
    }

    @Test
    void confirmationAndLegacyFallbackMessagesUseTheSameSixLanguageRenderer() {
        Map<String, String> expectedDetection = Map.of(
                "ENGLISH", "ENGLISH",
                "FRENCH", "FRENCH",
                "ARABIC", "ARABIC",
                "DARIJA_ARABIC", "DARIJA_ARABIC",
                "DARIJA_LATIN", "DARIJA_LATIN",
                "DARIJA_MIXED_FRENCH", "DARIJA_MIXED_FRENCH");
        for (Map.Entry<String, String> expected : expectedDetection.entrySet()) {
            for (Map.Entry<String, String> response : MESSAGES.entrySet()) {
                String visible = OwnerAssistantController.localized(expected.getKey(), response.getValue());
                assertEquals(expected.getValue(), AssistantLanguagePolicy.detect(visible),
                        expected.getKey() + " " + response.getKey() + " visible=" + visible);
            }
        }
    }

    @Test
    void briefCorrectionInheritsTheConversationLanguageStyle() {
        assertEquals("FRENCH", AssistantLanguagePolicy.requestLanguage(
                "Non, je voulais dire E2E Light A.", "ENGLISH", "FRENCH"));
        assertEquals("DARIJA_ARABIC", AssistantLanguagePolicy.requestLanguage(
                "لا، قصدت E2E Light B.", "ARABIC", "DARIJA_ARABIC"));

        String french = OwnerAssistantController.localized(
                AssistantLanguagePolicy.requestLanguage("Non, je voulais dire E2E Light A.", "ENGLISH", "FRENCH"),
                "I could not resolve one authorized device.");
        assertEquals("FRENCH", AssistantLanguagePolicy.detect(french));
        assertFalse(french.matches("(?is).*(could not|authorized|device).*"));

        String darija = OwnerAssistantController.localized(
                AssistantLanguagePolicy.requestLanguage("لا، قصدت E2E Light B.", "ARABIC", "DARIJA_ARABIC"),
                "The authorized device action was completed through CASAHOST.");
        assertEquals("DARIJA_ARABIC", AssistantLanguagePolicy.detect(darija));

        // Historical hosted Owner-visible output was formal/generic Arabic,
        // not a Darija-Arabic rendering. A short prior Darija turn must retain
        // the conversation style rather than downgrading to generic Arabic.
        assertEquals("ARABIC", AssistantLanguagePolicy.detect("تم تنفيذ الإجراء المصرح به عبر CASAHOST."));
    }
}
