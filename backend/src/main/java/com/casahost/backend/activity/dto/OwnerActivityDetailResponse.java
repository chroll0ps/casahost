package com.casahost.backend.activity.dto;

import com.casahost.backend.activity.entity.ActivityCategory;
import com.casahost.backend.activity.entity.ActivityOrigin;
import com.casahost.backend.activity.entity.ActivityOutcome;
import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;
import java.util.List;

/** Richer but still Owner-safe detail projection for a stable Activity key. */
@Value
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class OwnerActivityDetailResponse {
    String activityKey;
    ActivityCategory category;
    ActivityOrigin origin;
    ActivityOutcome outcome;
    String title;
    String description;
    Instant occurredAt;
    Instant plannedAt;
    Instant startedAt;
    Instant completedAt;
    Long durationMs;
    String actorLabel;
    Long propertyId;
    String propertyName;
    String roomName;
    String deviceName;
    String sceneName;
    String automationName;
    String scheduleName;
    String triggerSummary;
    String failureMessage;
    Integer actionCount;
    Integer completedActionCount;
    List<OwnerActivityActionResponse> actions;
    String relatedResourceType;
    Long relatedResourceId;
    String relatedResourceName;
    String iconKey;
}
