package com.casahost.backend.scenes.dto;

import lombok.Builder;
import lombok.Value;

import java.time.Instant;
import java.util.List;

@Value
@Builder
public class SceneExecutionResponse {
    Long executionId;
    Long sceneId;
    String sceneName;
    Long propertyId;
    Long requestedByUserId;
    String status;
    int totalActions;
    int completedActions;
    int failedActions;
    Instant startedAt;
    Instant completedAt;
    String failureCode;
    String failureMessage;
    List<SceneExecutionActionResponse> actions;
}
