package com.casahost.backend.ai;

import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.lang.reflect.Method;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OwnerAssistantDiagnosticIsolationTest {
    @Test
    void foreignResourceTraceIsNotReturnedToOrdinaryOwnerButKeyedE2eCanInspectIt() throws Exception {
        var controller = new OwnerAssistantController(null, null, null, null, null, null,
                null, null, null, null, null, null, null, null);
        ReflectionTestUtils.setField(controller, "e2eEnabled", true);
        ReflectionTestUtils.setField(controller, "e2eAccessKey", "local-test-only-key");
        var metadata = Map.<String, Object>of(
                "reason", "RESOURCE_RESOLUTION_REQUIRES_CLARIFICATION",
                "semanticBoundaryTrace", Map.of("spring_merged_device_reference", "Foreign Light"),
                "providerValidationDiagnostics", Map.of("json_path", "#/intent"));
        var response = new OwnerAssistantController.Presentation("CLARIFICATION", "id", "Please clarify.", metadata);
        Method projection = OwnerAssistantController.class.getDeclaredMethod("ownerVisiblePresentation",
                OwnerAssistantController.Presentation.class, String.class);
        projection.setAccessible(true);

        var owner = (OwnerAssistantController.Presentation) projection.invoke(controller, response, null);
        assertEquals("RESOURCE_RESOLUTION_REQUIRES_CLARIFICATION", owner.metadata().get("reason"));
        assertFalse(owner.metadata().containsKey("semanticBoundaryTrace"));
        assertFalse(owner.metadata().containsKey("providerValidationDiagnostics"));
        assertFalse(owner.toString().contains("Foreign Light"));

        var diagnostic = (OwnerAssistantController.Presentation) projection.invoke(controller, response, "local-test-only-key");
        assertTrue(diagnostic.metadata().containsKey("semanticBoundaryTrace"));
        var wrongKey = (OwnerAssistantController.Presentation) projection.invoke(controller, response, "wrong-key");
        assertFalse(wrongKey.metadata().containsKey("semanticBoundaryTrace"));
    }
}
