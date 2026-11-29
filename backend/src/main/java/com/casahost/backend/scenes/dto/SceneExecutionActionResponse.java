package com.casahost.backend.scenes.dto;

import com.fasterxml.jackson.databind.JsonNode;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

@Value
@Builder
public class SceneExecutionActionResponse {
    Long executionActionId;
    Long deviceId;
    String deviceKey;
    String deviceDisplayName;
    String deviceType;
    Long roomId;
    String capabilityCode;
    JsonNode parameters;
    Integer executionOrder;
    String status;
    String requestId;
    String failureCode;
    Instant startedAt;
    Instant completedAt;
}
