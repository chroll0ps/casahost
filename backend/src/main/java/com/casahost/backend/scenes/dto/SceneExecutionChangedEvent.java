package com.casahost.backend.scenes.dto;

import lombok.Builder;
import lombok.Value;

import java.time.Instant;

/**
 * Stable, owner-safe realtime representation of a committed scene execution
 * change.  It intentionally contains orchestration state only; device truth
 * continues to arrive through the existing device events.
 */
@Value
@Builder
public class SceneExecutionChangedEvent {
    Long sceneId;
    String sceneName;
    Long executionId;
    Long propertyId;
    String status;
    int totalActions;
    int completedActions;
    int failedActions;
    CurrentAction currentAction;
    String failureCode;
    Instant startedAt;
    Instant completedAt;

    @Value
    @Builder
    public static class CurrentAction {
        Long executionActionId;
        Long deviceId;
        String deviceName;
        String capabilityCode;
        Integer executionOrder;
        String status;
        String requestId;
    }
}
