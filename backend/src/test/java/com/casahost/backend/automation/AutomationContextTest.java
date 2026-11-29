package com.casahost.backend.automation;

import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class AutomationContextTest {

    @Test
    void manualRootIsServerGeneratedAndDepthZero() {
        AutomationContext context = AutomationContext.manualRoot();

        assertEquals(AutomationOriginType.MANUAL, context.originType());
        assertNotNull(UUID.fromString(context.causalChainId()));
        assertEquals(0, context.automationDepth());
    }

    @Test
    void scheduleRootCarriesRunAndDepthZero() {
        AutomationContext context = AutomationContext.scheduleRoot(42L);

        assertEquals(AutomationOriginType.SCHEDULE, context.originType());
        assertEquals(42L, context.originScheduleRunId());
        assertEquals(0, context.automationDepth());
    }

    @Test
    void ruleContextCarriesRuleLineage() {
        String chainId = UUID.randomUUID().toString();
        AutomationContext context = AutomationContext.rule(9L, chainId, 1, null);

        assertEquals(AutomationOriginType.RULE, context.originType());
        assertEquals(chainId, context.causalChainId());
        assertEquals(1, context.automationDepth());
        assertEquals(9L, context.originRuleExecutionId());
    }

    @Test
    void invalidDepthAndChainFailClosed() {
        assertThrows(IllegalArgumentException.class,
                () -> new AutomationContext(AutomationOriginType.MANUAL, "not-a-uuid", 0,
                        null, null, null));
        assertThrows(IllegalArgumentException.class,
                () -> new AutomationContext(AutomationOriginType.RULE, UUID.randomUUID().toString(), -1,
                        null, 1L, null));
    }
}
