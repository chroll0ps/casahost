package com.casahost.backend.ai;

import com.casahost.backend.ml.gateway.MlContracts.AssistantIntent;
import com.casahost.backend.ml.gateway.MlContracts.AssistantContextDirective;
import com.casahost.backend.ml.gateway.MlContracts.AssistantContextReference;
import com.casahost.backend.ml.gateway.MlContracts.SemanticWorkflowStep;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.*;

class AssistantStructuredContextTest {

    @Test
    void automationTypedSpecAndOrdinalReferenceSurviveContextMergeWithoutExecutionAuthority() {
        var spec = new com.casahost.backend.ml.gateway.MlContracts.AutomationSpec(
                "Room condition", "scene:12", "device:18", "TELEMETRY_THRESHOLD",
                "temperature", "GT", 28, null, 30, true);
        var context = AssistantStructuredContext.empty(7L).withResultSet(List.of("automation:41", "automation:42"), 7L);
        var intent = new AssistantIntent("AUTOMATION_ACTION_REQUEST", "ENGLISH", "ENGLISH", null,
                null, null, "UPDATE", null, null, List.of(), false, null,
                "CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("LAST_RESULT_ITEM", null, 2), null, spec);
        var resolved = context.resolveFollowUp(intent);
        assertFalse(resolved.needsClarification());
        assertEquals("automation:42", resolved.deviceReference());
        assertSame(spec, resolved.automationSpec());
        assertFalse(resolved.executionAllowed());
    }

    @Test
    void canonicalSingleReadReferenceSupportsSafeFollowUpWithoutRenderedText() {
        var context = AssistantStructuredContext.empty(7L).withReadReference(null, "schedule:21", 7L);
        assertEquals("schedule:21", context.lastScheduleReference());
        assertEquals("schedule:21", context.lastDeviceReference());
        var scene = context.withReadReference(null, "scene:12", 7L);
        assertEquals("scene:12", scene.lastSceneReference());
        assertEquals("schedule:21", scene.lastScheduleReference());
        assertNull(scene.scopedTo(8L).lastDeviceReference());
    }

    @Test
    void typedMixedWorkflowDoesNotRequireSingleActionFieldsAtEnvelopeLevel() {
        List<SemanticWorkflowStep> steps = List.of(
                new SemanticWorkflowStep("device-1", "DEVICE_ACTION", List.of(), "7", "Bedroom",
                        "Light A", java.util.Map.of("action", "TURN_OFF"), java.util.Map.of()),
                new SemanticWorkflowStep("schedule-2", "CREATE_SCHEDULE", List.of(), "7", "Bedroom",
                        "Light A", java.util.Map.of("action", "TURN_ON", "local_time", "19:00"), java.util.Map.of()));
        AssistantIntent plan = new AssistantIntent("WORKFLOW_REQUEST", "ENGLISH", "ENGLISH",
                null, null, null, null, null, null, steps, false, null,
                "CONFIRMATION_REQUIRED", false, null);

        AssistantIntent merged = AssistantStructuredContext.empty(7L).resolveFollowUp(plan);

        assertFalse(merged.needsClarification());
        assertEquals(steps, merged.workflowSteps());
        assertFalse(merged.executionAllowed());
        assertTrue(AssistantStructuredContext.empty(7L).resolveFollowUp(new AssistantIntent(
                "WORKFLOW_REQUEST", "ENGLISH", "ENGLISH", null, null, null, null,
                null, null, List.of(), false, null, "CONFIRMATION_REQUIRED", false, null))
                .needsClarification());
    }

    @Test
    void persistsTypedIntentAndKeepsHintsBounded() {
        AssistantIntent intent = new AssistantIntent(
                "DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH", "Bedroom",
                "Main Light", null, "TURN_OFF", null, null, List.of(),
                false, null, "CONFIRMATION_REQUIRED", false, null);

        AssistantStructuredContext context = AssistantStructuredContext.empty(7L)
                .withIntent(intent, 7L)
                .withResultSet(java.util.stream.IntStream.range(0, 40).mapToObj(i -> "device-" + i).toList(), 7L);

        assertEquals("DEVICE_ACTION_REQUEST", context.lastIntent());
        assertEquals("Main Light", context.lastDeviceReference());
        assertEquals(20, context.lastResultSet().size());
        assertEquals("assistant-semantic-context-v3", context.providerHints().get("semantic_context_contract"));
        assertEquals("DEVICE_ACTION_REQUEST", context.providerHints().get("last_intent"));
        assertTrue(context.providerHints().get("last_result_set").split(" \\| ").length <= 20);
    }

    @Test
    void oldPersistedJsonWithoutIntentRemainsReadableAndCannotGrantAccess() throws Exception {
        com.fasterxml.jackson.databind.ObjectMapper mapper = new com.fasterxml.jackson.databind.ObjectMapper();
        AssistantStructuredContext context = mapper.readValue(
                "{\"lastPropertyReference\":\"7\",\"lastDeviceReference\":\"Main Light\",\"contextVersion\":2}",
                AssistantStructuredContext.class);

        assertNull(context.lastIntent());
        assertEquals("7", context.lastPropertyReference());
        assertEquals("Main Light", context.lastDeviceReference());
    }

    @Test
    void resolvesTypedOrdinalAndSameOperationWithoutRenderedText() {
        AssistantStructuredContext context = AssistantStructuredContext.empty(7L)
                .withResultSet(List.of("Light A", "Light B"), 7L)
                .withIntent(new AssistantIntent("DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH",
                        "Bedroom", "Light A", null, "TURN_OFF", null, null, List.of(), false, null,
                        "CONFIRMATION_REQUIRED", false, null), 7L);
        AssistantIntent followUp = new AssistantIntent("DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH",
                null, "second", null, null, null, null, List.of(), false, null,
                "CONFIRMATION_REQUIRED", false, null);

        AssistantIntent resolved = context.resolveFollowUp(followUp);
        assertEquals("Light B", resolved.deviceReference());
        assertEquals("TURN_OFF", resolved.requestedAction());
    }

    @Test
    void ordinalPhraseWithTargetNounUsesTypedResultSet() {
        AssistantStructuredContext context = AssistantStructuredContext.empty(7L)
                .withResultSet(List.of("E2E Light A", "E2E Light B"), 7L);
        AssistantIntent followUp = new AssistantIntent("DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH",
                null, "second device", null, "TURN_OFF", null, null, List.of(), false, null,
                "NO_CONFIRMATION_REQUIRED", false, null);

        AssistantIntent resolved = context.resolveFollowUp(followUp);
        assertEquals("E2E Light B", resolved.deviceReference());
        assertEquals("TURN_OFF", resolved.requestedAction());
    }

    @Test
    void firstSecondAndThirdTypedOrdinalsPreserveOneBasedOrdering() {
        AssistantStructuredContext context = AssistantStructuredContext.empty(7L)
                .withResultSet(List.of("E2E AC A", "E2E Curtain A", "E2E Light A", "E2E Light B"), 7L)
                .withIntent(intent("ENGLISH", "Bedroom", "E2E Light A", "TURN_OFF", null), 7L);

        assertEquals("E2E AC A", ordinal(context, 1).deviceReference());
        assertEquals("E2E Curtain A", ordinal(context, 2).deviceReference());
        assertEquals("E2E Light A", ordinal(context, 3).deviceReference());
        assertEquals("TURN_OFF", ordinal(context, 3).requestedAction());
        assertFalse(ordinal(context, 3).executionAllowed());
    }

    @Test
    void ordinalDeviceActionNeedsNoRoomHintBeforeCanonicalSpringResolution() {
        AssistantStructuredContext context = AssistantStructuredContext.empty(7L)
                .withResultSet(List.of("E2E AC A", "E2E Curtain A", "E2E Light A", "E2E Light B"), 7L);
        AssistantIntent providerPlan = new AssistantIntent("DEVICE_ACTION_REQUEST", "FRENCH", "FRENCH",
                null, null, null, "TURN_OFF", null, null, List.of(), false, null,
                "CONFIRMATION_REQUIRED", false, null,
                new com.casahost.backend.ml.gateway.MlContracts.AssistantContextReference(
                        "LAST_RESULT_ITEM", null, 3), null);

        AssistantIntent merged = context.resolveFollowUp(providerPlan);

        assertEquals("E2E Light A", merged.deviceReference());
        assertNull(merged.roomReference());
        assertEquals("TURN_OFF", merged.requestedAction());
        assertFalse(merged.needsClarification());
        assertFalse(merged.executionAllowed());
    }

    @Test
    void ordinalSetupStateIsOrderedAndSurvivesTypedJsonPersistence() throws Exception {
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper().findAndRegisterModules();
        AssistantStructuredContext original = AssistantStructuredContext.empty(7L)
                .withResultSet(List.of("E2E AC A", "E2E Curtain A", "E2E Light A"), 7L);

        AssistantStructuredContext restored = mapper.readValue(mapper.writeValueAsString(original), AssistantStructuredContext.class);
        assertEquals("7", restored.lastPropertyReference());
        assertEquals(original.lastResultSet(), restored.lastResultSet());
        assertEquals("E2E Light A", ordinal(restored, 3).deviceReference());
    }

    @Test
    void outOfRangeMissingExpiredAndForeignOrdinalReferencesFailClosed() {
        AssistantStructuredContext valid = AssistantStructuredContext.empty(7L)
                .withResultSet(List.of("A", "B", "C"), 7L)
                .withIntent(intent("ENGLISH", "Bedroom", "A", "TURN_OFF", null), 7L);
        AssistantIntent outOfRange = ordinal(valid, 4);
        assertTrue(outOfRange.needsClarification());
        assertFalse(outOfRange.executionAllowed());

        AssistantStructuredContext empty = AssistantStructuredContext.empty(7L);
        assertTrue(ordinal(empty, 1).needsClarification());
        assertFalse(ordinal(empty, 1).executionAllowed());

        AssistantStructuredContext expired = valid.withPending("pending", "DEVICE", Instant.now().minusSeconds(1), 7L);
        AssistantIntent expiredResult = ordinal(expired, 2);
        assertTrue(expiredResult.needsClarification());
        assertFalse(expiredResult.executionAllowed());

        AssistantStructuredContext foreign = valid.scopedTo(8L);
        AssistantIntent foreignResult = ordinal(foreign, 2);
        assertTrue(foreignResult.needsClarification());
        assertFalse(foreignResult.executionAllowed());
        assertTrue(foreign.lastResultSet().isEmpty());
    }

    @Test
    void syntheticMultilingualContextMatrixCoversTenCasesPerCategory() {
        String[] languages = {"ENGLISH", "FRENCH", "ARABIC", "DARIJA_ARABIC", "DARIJA_LATIN", "DARIJA_MIXED_FRENCH"};
        for (int index = 0; index < 10; index++) {
            String language = languages[index % languages.length];
            AssistantStructuredContext base = AssistantStructuredContext.empty(7L)
                    .withResultSet(List.of("Bedroom Light", "Salon Light", "Hall Light"), 7L)
                    .withIntent(intent(language, "Bedroom", "Bedroom Light", "TURN_OFF", null), 7L);

            AssistantIntent pronoun = base.resolveFollowUp(intent(language, null, "it", null, null));
            assertEquals("Bedroom Light", pronoun.deviceReference(), "pronoun " + index);
            assertEquals("TURN_OFF", pronoun.requestedAction(), "pronoun operation " + index);

            AssistantIntent ordinal = base.resolveFollowUp(intent(language, null, "second device", null, null));
            assertEquals("Salon Light", ordinal.deviceReference(), "ordinal " + index);
            assertEquals("TURN_OFF", ordinal.requestedAction(), "ordinal operation " + index);

            AssistantIntent correction = base.resolveFollowUp(intent(language, "Salon", "Salon Light", null, null));
            assertEquals("Salon", correction.roomReference(), "correction room " + index);
            assertEquals("TURN_OFF", correction.requestedAction(), "correction operation " + index);

            AssistantIntent sameOperation = base.resolveFollowUp(intent(language, "Salon", "Salon Light", null, null));
            assertEquals("Salon Light", sameOperation.deviceReference(), "same-operation target " + index);
            assertEquals("TURN_OFF", sameOperation.requestedAction(), "same-operation action " + index);

            AssistantStructuredContext pending = base.withPending("proposal-" + index, "SCHEDULE", Instant.now().plusSeconds(60), 7L);
            AssistantStructuredContext modified = pending.withIntent(intent(language, "Bedroom", "Bedroom Light", "UPDATE", "22:00"), 7L);
            assertEquals("22:00", modified.lastParameter(), "plan modification " + index);
            assertEquals("proposal-" + index, pending.pendingProposalId(), "plan binding " + index);
            assertNull(pending.clearPending().pendingProposalId(), "cancellation " + index);
        }
    }

    @Test
    void expiredAndForeignContextCannotResolveReferences() {
        AssistantStructuredContext expired = AssistantStructuredContext.empty(7L)
                .withIntent(intent("ENGLISH", "Bedroom", "Bedroom Light", "TURN_OFF", null), 7L)
                .withPending("expired", "DEVICE", Instant.now().minusSeconds(1), 7L);
        AssistantIntent expiredResult = expired.resolveFollowUp(intent("ENGLISH", null, "it", null, null));
        assertTrue(expiredResult.needsClarification());
        assertFalse(expiredResult.executionAllowed());

        AssistantStructuredContext foreign = AssistantStructuredContext.empty(7L)
                .withIntent(intent("ENGLISH", "Bedroom", "Bedroom Light", "TURN_OFF", null), 7L)
                .scopedTo(8L);
        AssistantIntent foreignResult = foreign.resolveFollowUp(intent("ENGLISH", null, "it", null, null));
        assertNull(foreignResult.deviceReference());
        assertTrue(foreignResult.needsClarification());
    }

    @Test
    void typedReferenceContractResolvesOrdinalAndReuseWithoutRenderedText() {
        AssistantStructuredContext context = AssistantStructuredContext.empty(7L)
                .withResultSet(List.of("Bedroom Light", "Salon Light"), 7L)
                .withIntent(intent("ENGLISH", "Bedroom", "Bedroom Light", "TURN_OFF", null), 7L);
        AssistantIntent followUp = new AssistantIntent(
                "DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH", null, null, null, null,
                null, null, List.of(), false, null, "CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("LAST_RESULT_ITEM", null, 2),
                new AssistantContextDirective(true, true, null, true, null));

        AssistantIntent resolved = context.resolveFollowUp(followUp);
        assertEquals("Salon Light", resolved.deviceReference());
        assertEquals("TURN_OFF", resolved.requestedAction());
        assertFalse(resolved.executionAllowed());
    }

    @Test
    void explicitCorrectionReplacesStaleLastResolvedResourceAndPreservesOperation() {
        AssistantStructuredContext context = AssistantStructuredContext.empty(7L)
                .withIntent(intent("ENGLISH", "Bedroom", "E2E Light A", "TURN_OFF", null), 7L);
        AssistantIntent correction = new AssistantIntent(
                "DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH", "Bedroom", "E2E Light B", null,
                null, null, null, List.of(), false, null, "NO_CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("LAST_RESOLVED_RESOURCE", "E2E Light A", null),
                new AssistantContextDirective(true, true, null, true, null));

        AssistantIntent resolved = context.resolveFollowUp(correction);

        assertEquals("E2E Light B", resolved.deviceReference());
        assertEquals("TURN_OFF", resolved.requestedAction());
        assertEquals("Bedroom", resolved.roomReference());
        assertFalse(resolved.needsClarification());
        assertFalse(resolved.executionAllowed());
    }

    @Test
    void sameOperationReusesOperationButNotPreviousResourceIdentity() {
        AssistantStructuredContext context = AssistantStructuredContext.empty(7L)
                .withIntent(intent("ENGLISH", "Bedroom", "E2E Light A", "TURN_OFF", null), 7L);
        AssistantIntent sameOperation = new AssistantIntent(
                "DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH", "Bedroom", "E2E AC A", null,
                null, null, null, List.of(), false, null, "NO_CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("LAST_RESOLVED_RESOURCE", "E2E Light A", null),
                new AssistantContextDirective(true, true, null, false, null));

        AssistantIntent resolved = context.resolveFollowUp(sameOperation);

        assertEquals("E2E AC A", resolved.deviceReference());
        assertEquals("TURN_OFF", resolved.requestedAction());
        assertFalse(resolved.executionAllowed());
    }

    @Test
    void correctionMayReplaceBothRoomAndResourceWithoutReintroducingOldTarget() {
        AssistantStructuredContext context = AssistantStructuredContext.empty(7L)
                .withIntent(intent("ENGLISH", "Bedroom", "Bedroom Light", "TURN_OFF", null), 7L);
        AssistantIntent correction = new AssistantIntent(
                "DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH", "Kitchen", "Kitchen Light", null,
                null, null, null, List.of(), false, null, "NO_CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("LAST_RESOLVED_RESOURCE", "Bedroom Light", null),
                new AssistantContextDirective(true, true, null, true, null));

        AssistantIntent resolved = context.resolveFollowUp(correction);

        assertEquals("Kitchen Light", resolved.deviceReference());
        assertEquals("Kitchen", resolved.roomReference());
        assertEquals("TURN_OFF", resolved.requestedAction());
    }

    @Test
    void previousParameterIsReusedOnlyWhenCapabilityReuseIsExplicit() {
        AssistantStructuredContext context = AssistantStructuredContext.empty(7L)
                .withIntent(intent("ENGLISH", "Bedroom", "E2E AC A", "SET_TEMPERATURE", 22), 7L);
        AssistantIntent reuseCapability = new AssistantIntent(
                "DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH", "Salon", "Salon AC", null,
                null, null, null, List.of(), false, null, "NO_CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("LAST_RESOLVED_RESOURCE", "E2E AC A", null),
                new AssistantContextDirective(true, true, null, true, null));
        AssistantIntent noCapabilityReuse = new AssistantIntent(
                "DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH", "Salon", "Salon AC", null,
                null, null, null, List.of(), false, null, "NO_CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("LAST_RESOLVED_RESOURCE", "E2E AC A", null),
                new AssistantContextDirective(true, false, null, true, null));

        Object reusedParameter = context.resolveFollowUp(reuseCapability).parameterValue();
        assertTrue(reusedParameter instanceof Number);
        assertEquals(22.0, ((Number) reusedParameter).doubleValue());
        assertNull(context.resolveFollowUp(noCapabilityReuse).parameterValue());
    }

    @Test
    void ownerResponseLanguageSurvivesPersistenceAndPendingStateCancellation() throws Exception {
        AssistantStructuredContext context = AssistantStructuredContext.empty(7L)
                .withIntent(intent("DARIJA_LATIN", "Bedroom", "E2E Light A", "TURN_OFF", null), 7L)
                .withPending("proposal-1", "DEVICE", Instant.now().plusSeconds(60), 7L);
        var mapper = new com.fasterxml.jackson.databind.ObjectMapper().findAndRegisterModules();
        context = mapper.readValue(mapper.writeValueAsString(context), AssistantStructuredContext.class);

        assertEquals("DARIJA_LATIN", context.lastResponseLanguage());
        assertFalse(context.providerHints().containsKey("last_response_language"));
        assertEquals("DARIJA_LATIN", context.clearPending().lastResponseLanguage());
    }

    @Test
    void typedPendingPlanCancellationClearsOnlyThroughExplicitRuntimeState() {
        AssistantStructuredContext context = AssistantStructuredContext.empty(7L)
                .withPending("proposal-1", "SCHEDULE", Instant.now().plusSeconds(60), 7L);
        AssistantIntent cancel = new AssistantIntent(
                "SCHEDULE_ACTION_REQUEST", "ENGLISH", "ENGLISH", null, null, null, null,
                null, null, List.of(), false, null, "CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("PENDING_PLAN", "proposal-1", null),
                new AssistantContextDirective(false, false, null, false, "CANCEL_PENDING_PLAN"));

        AssistantIntent resolved = context.resolveFollowUp(cancel);
        assertEquals("CANCEL", resolved.requestedAction());
        assertFalse(resolved.executionAllowed());
        assertEquals("proposal-1", context.pendingProposalId());
        assertNull(context.clearPending().pendingProposalId());
    }

    private static AssistantIntent intent(String language, String room, String device, String action, Object parameter) {
        return new AssistantIntent("DEVICE_ACTION_REQUEST", language, language, room, device, null, action,
                parameter, null, List.of(), false, null, "NO_CONFIRMATION_REQUIRED", false, null);
    }

    private static AssistantIntent ordinal(AssistantStructuredContext context, int oneBasedOrdinal) {
        AssistantIntent followUp = new AssistantIntent("DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH",
                null, null, null, null, null, null, List.of(), false, null,
                "NO_CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("LAST_RESULT_ITEM", null, oneBasedOrdinal),
                new AssistantContextDirective(true, true, null, true, null));
        return context.resolveFollowUp(followUp);
    }
}
