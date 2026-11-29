package com.casahost.backend.scenes.dto;

import lombok.Builder;
import lombok.Value;

import java.time.Instant;

@Value
@Builder
public class SceneSummaryResponse {
    Long id;
    Long propertyId;
    String propertyName;
    String name;
    String description;
    String iconKey;
    boolean active;
    Long version;
    int actionCount;
    int enabledActionCount;
    Instant createdAt;
    Instant updatedAt;
}
