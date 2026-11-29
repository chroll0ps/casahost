package com.casahost.backend.activity.dto;

import com.casahost.backend.activity.entity.ActivityOutcome;
import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

/** Human-safe child action result used by Scene/Automation/Schedule details. */
@Value
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class OwnerActivityActionResponse {
    String deviceName;
    String roomName;
    String actionLabel;
    String resultLabel;
    ActivityOutcome outcome;
    Instant startedAt;
    Instant completedAt;
    String safeFailureMessage;
}
