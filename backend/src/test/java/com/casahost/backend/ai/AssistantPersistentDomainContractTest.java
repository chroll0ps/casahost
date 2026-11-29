package com.casahost.backend.ai;

import com.casahost.backend.ml.gateway.MlContracts.AssistantIntent;
import com.casahost.backend.ml.gateway.MlContracts.AutomationSpec;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class AssistantPersistentDomainContractTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void registrySeparatesReadOnlyAndPersistentMutationTools() {
        var registry = new AssistantToolRegistry();
        for (String name : new String[]{"get_next_schedule", "get_scene_detail", "list_automations", "get_automation_detail"}) {
            assertTrue(registry.metadata(name).readOnly());
        }
        for (String name : new String[]{"update_schedule_from_proposal", "create_automation_from_proposal",
                "update_automation_from_proposal", "enable_automation_from_proposal",
                "disable_automation_from_proposal", "delete_automation_from_proposal"}) {
            assertFalse(registry.metadata(name).readOnly());
            assertTrue(registry.metadata(name).confirmationRequired());
        }
    }

    @Test
    void automationSpecSurvivesPythonStyleJsonAndCannotCarryArbitraryRuleTree() throws Exception {
        String json = """
                {"intent":"AUTOMATION_ACTION_REQUEST","language":"ENGLISH","response_language":"ENGLISH",
                 "requested_action":"CREATE","needs_clarification":false,"execution_allowed":false,
                 "automation_spec":{"name":"Warm room","scene_reference":"scene:12",
                  "source_device_reference":"device:18","trigger_type":"TELEMETRY_THRESHOLD",
                  "source_field":"temperature","comparison_operator":"GT","comparison_value":28,
                  "cooldown_seconds":30}}
                """;
        AssistantIntent intent = mapper.readValue(json, AssistantIntent.class);
        assertEquals("CREATE", intent.requestedAction());
        assertEquals("scene:12", intent.automationSpec().sceneReference());
        assertEquals(28, intent.automationSpec().comparisonValue());
        assertEquals(intent.automationSpec(), intent.withResponseLanguage("FRENCH").automationSpec());
        assertFalse(intent.executionAllowed());
        assertThrows(IllegalArgumentException.class, () -> new AutomationSpec("Bad", null, null,
                null, null, null, java.util.Map.of("command", "unlock"), null, null, null));
    }
}
