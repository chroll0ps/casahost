package com.casahost.backend.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Method;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

class OwnerAssistantSafeRecoveryProjectionTest {
    private final ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();
    private final OwnerAssistantController controller = new OwnerAssistantController(
            null, null, null, null, null, null, null, null, null, null, null, null, null, mapper);

    @Test
    void readOnlyPresentationsHaveNoProposalIdAndDoNotThrow() throws Exception {
        Method method = OwnerAssistantController.class.getDeclaredMethod("proposalIdOf",
                OwnerAssistantController.Presentation.class);
        method.setAccessible(true);
        for (String type : List.of("TEXT", "CLARIFICATION", "SAFE_ERROR")) {
            var item = new OwnerAssistantController.Presentation(type, UUID.randomUUID().toString(),
                    "Read-only result", Map.of("tool", "list_schedules", "outcome", "SUCCESS"));
            assertEquals(Optional.empty(), method.invoke(controller, item));
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    void recoveredWorkflowProjectionDoesNotExposeDurableChildIdentifiers() throws Exception {
        Method method = OwnerAssistantController.class.getDeclaredMethod("safeWorkflowStepViews",
                com.fasterxml.jackson.databind.JsonNode.class);
        method.setAccessible(true);
        var steps = mapper.readTree("""
                [{"id":"internal-step-id","proposalId":"internal-proposal-id","order":1,
                  "roomName":"Bedroom","deviceName":"Main Light","action":"TURN_OFF",
                  "value":null,"status":"PENDING","detail":"Awaiting confirmation"}]
                """);

        List<Map<String, Object>> projected = (List<Map<String, Object>>) method.invoke(controller, steps);

        assertEquals(1, projected.size());
        Map<String, Object> step = projected.get(0);
        assertEquals("step-1", step.get("stepId"));
        assertEquals("Bedroom", step.get("roomName"));
        assertEquals("Main Light", step.get("deviceName"));
        assertFalse(step.containsKey("id"));
        assertFalse(step.containsKey("proposalId"));
        assertFalse(step.values().contains("internal-step-id"));
        assertFalse(step.values().contains("internal-proposal-id"));
    }

    @Test
    void unsuccessfulCancellationIsNeverPresentedAsSuccess() {
        var cancelled = OwnerAssistantController.cancellationPresentation("FRENCH", "CANCELLED");
        var alreadyCompleted = OwnerAssistantController.cancellationPresentation("FRENCH", "COMPLETED");

        assertEquals("TEXT", cancelled.type());
        assertTrue(cancelled.message().contains("Annulé"));
        assertEquals("SAFE_ERROR", alreadyCompleted.type());
        assertTrue(alreadyCompleted.message().contains("annuler"));
        assertEquals("COMPLETED", alreadyCompleted.metadata().get("status"));
    }
}
