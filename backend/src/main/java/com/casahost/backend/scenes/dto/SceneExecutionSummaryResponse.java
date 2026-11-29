package com.casahost.backend.scenes.dto;

import lombok.Builder;
import lombok.Value;

import java.time.Instant;

@Value
@Builder
public class SceneExecutionSummaryResponse {
    Long executionId;
    Long sceneId;
    String sceneName;
    Long propertyId;
    String status;
    int totalActions;
    int completedActions;
    int failedActions;
    Long requestedByUserId;
    String requestedByDisplayName;
    Instant startedAt;
    Instant completedAt;
    String failureCode;
}
