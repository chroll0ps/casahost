package com.casahost.backend.rules.dto;

import lombok.Builder;
import lombok.Value;

import java.time.Instant;

/** Small owner-safe snapshot sent when Rule configuration changes. */
@Value
@Builder
public class RuleChangedEvent {
    Long ruleId;
    Long propertyId;
    String name;
    boolean enabled;
    Long version;
    Instant updatedAt;
    Instant archivedAt;
}
