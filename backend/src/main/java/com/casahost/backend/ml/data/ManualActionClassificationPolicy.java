package com.casahost.backend.ml.data;

import com.casahost.backend.automation.AutomationOriginType;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.scenes.entity.SceneExecution;

/**
 * The single extraction policy for high-confidence manual behaviour.  An
 * actor alone is not evidence of a manual action: automated executions can
 * carry the owner who configured them.  Direct commands are therefore
 * identified by the absence of Scene lineage plus a known requesting owner.
 */
public final class ManualActionClassificationPolicy {
    private ManualActionClassificationPolicy() { }

    public enum Classification { DIRECT_MANUAL_OWNER, ASSISTANT, SCENE, SCHEDULE, AUTOMATION, SYSTEM, UNKNOWN }

    public static Classification classify(DeviceCommand command) {
        if (command == null || command.getRequestedByUserId() == null) return Classification.UNKNOWN;
        if (command.getOrigin() == com.casahost.backend.execution.entity.DeviceCommandOrigin.ASSISTANT) {
            return Classification.ASSISTANT;
        }
        if (command.getSceneExecution() != null) return classify(command.getSceneExecution());
        return command.getStatus() == null ? Classification.UNKNOWN : Classification.DIRECT_MANUAL_OWNER;
    }

    public static Classification classify(SceneExecution execution) {
        if (execution == null || execution.getOriginType() == null) return Classification.UNKNOWN;
        return switch (execution.getOriginType()) {
            case MANUAL -> Classification.SCENE;
            case SCHEDULE -> Classification.SCHEDULE;
            case RULE -> Classification.AUTOMATION;
            case SYSTEM -> Classification.SYSTEM;
        };
    }

    public static boolean isDirectManualOwner(DeviceCommand command) {
        return classify(command) == Classification.DIRECT_MANUAL_OWNER;
    }

    public static boolean isKnownAutomated(SceneExecution execution) {
        if (execution == null) return false;
        AutomationOriginType origin = execution.getOriginType();
        return origin == AutomationOriginType.SCHEDULE || origin == AutomationOriginType.RULE;
    }
}
