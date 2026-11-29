package com.casahost.backend.activity.dto;

import com.casahost.backend.activity.entity.ActivityCategory;
import com.casahost.backend.activity.entity.ActivityOrigin;
import com.casahost.backend.activity.entity.ActivityOutcome;
import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

/**
 * Safe, card-sized Owner projection.  Source implementation identifiers and
 * raw payloads are intentionally not part of this DTO.
 */
@Value
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class OwnerActivitySummaryResponse {
    String activityKey;
    ActivityCategory category;
    ActivityOrigin origin;
    ActivityOutcome outcome;
    String title;
    String summary;
    Instant occurredAt;
    String actorLabel;
    Long propertyId;
    String propertyName;
    String contextLabel;
    String relatedResourceType;
    Long relatedResourceId;
    String relatedResourceName;
    String iconKey;
    Integer actionCount;
    Integer completedActionCount;
}
