package com.casahost.backend.guestaccess.dto;

import com.casahost.backend.guestaccess.entity.AccessPointType;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

@Value
@Builder
public class AccessPointSummaryResponse {
    Long id;
    Long propertyId;
    Long roomId;
    Long deviceId;
    String displayName;
    AccessPointType type;
    boolean active;
    Instant createdAt;
    Instant updatedAt;
}
