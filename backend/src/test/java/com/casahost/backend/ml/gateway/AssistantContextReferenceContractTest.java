package com.casahost.backend.ml.gateway;

import com.casahost.backend.ml.gateway.MlContracts.AssistantContextReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

class AssistantContextReferenceContractTest {
    @Test
    void acceptsOnlyTheCanonicalDiscriminatedShapes() {
        assertDoesNotThrow(() -> new AssistantContextReference("EXPLICIT_RESOURCE", "E2E Light A", null));
        assertDoesNotThrow(() -> new AssistantContextReference("LAST_RESOLVED_RESOURCE", null, null));
        assertDoesNotThrow(() -> new AssistantContextReference("LAST_RESULT_ITEM", null, 3));
        assertDoesNotThrow(() -> new AssistantContextReference("LAST_ROOM", "Bedroom", null));
        assertDoesNotThrow(() -> new AssistantContextReference("PENDING_PLAN", "plan-ref", null));
    }

    @Test
    void rejectsMalformedOrLegacyOverlappingShapes() {
        assertThrows(IllegalArgumentException.class, () -> new AssistantContextReference(null, "Bedroom", null));
        assertThrows(IllegalArgumentException.class, () -> new AssistantContextReference("OTHER", "Bedroom", null));
        assertThrows(IllegalArgumentException.class, () -> new AssistantContextReference("LAST_RESULT_ITEM", "Light A", 2));
        assertThrows(IllegalArgumentException.class, () -> new AssistantContextReference("LAST_RESULT_ITEM", null, 0));
        assertThrows(IllegalArgumentException.class, () -> new AssistantContextReference("LAST_ROOM", "Bedroom", 1));
        assertThrows(IllegalArgumentException.class, () -> new AssistantContextReference("EXPLICIT_RESOURCE", null, null));
    }

    @Test
    void springJsonParserRejectsAdditionalContextReferenceFields() {
        ObjectMapper mapper = new ObjectMapper();
        assertThrows(Exception.class, () -> mapper.readValue(
                "{\"kind\":\"LAST_RESULT_ITEM\",\"ordinal\":2,\"unexpected\":true}",
                AssistantContextReference.class));
    }
}
