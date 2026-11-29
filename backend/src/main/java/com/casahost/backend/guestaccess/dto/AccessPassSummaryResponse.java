package com.casahost.backend.guestaccess.dto;

import com.casahost.backend.guestaccess.entity.AccessPassStatus;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

@Value
@Builder
public class AccessPassSummaryResponse {
    Long id;
    Long propertyId;
    GuestSummaryResponse guest;
    Instant validFrom;
    Instant validUntil;
    Long maxUses;
    long usesConsumed;
    AccessPassStatus effectiveStatus;
    int accessPointCount;
    Instant revokedAt;
    Instant createdAt;
    Instant updatedAt;
}
