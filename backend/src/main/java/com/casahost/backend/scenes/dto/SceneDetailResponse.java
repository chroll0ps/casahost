package com.casahost.backend.scenes.dto;

import lombok.Builder;
import lombok.Value;

import java.time.Instant;
import java.util.List;

@Value
@Builder
public class SceneDetailResponse {
    Long id;
    Long propertyId;
    String propertyName;
    String name;
    String description;
    String iconKey;
    boolean active;
    Long version;
    List<SceneActionResponse> actions;
    Instant createdAt;
    Instant updatedAt;
}
