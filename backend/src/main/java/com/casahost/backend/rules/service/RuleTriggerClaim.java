package com.casahost.backend.rules.service;

/** Immutable hand-off from the short claim transaction to scene dispatch. */
public record RuleTriggerClaim(Long ruleExecutionId,
                               Long ruleId,
                               Long propertyId,
                               Long sceneId,
                               Long actorId,
                               Long sourceDeviceId,
                               Long triggerSequence,
                               Long ruleVersion,
                               String idempotencyKey,
                               String triggerSnapshot,
                               String causalChainId,
                               Integer automationDepth,
                               Long parentRuleExecutionId) {

    /** Backward-compatible constructor for existing tests and callers. */
    public RuleTriggerClaim(Long ruleExecutionId, Long ruleId, Long propertyId, Long sceneId, Long actorId,
                            Long sourceDeviceId, Long triggerSequence, Long ruleVersion, String idempotencyKey,
                            String triggerSnapshot) {
        this(ruleExecutionId, ruleId, propertyId, sceneId, actorId, sourceDeviceId, triggerSequence, ruleVersion,
                idempotencyKey, triggerSnapshot, null, null, null);
    }
}
