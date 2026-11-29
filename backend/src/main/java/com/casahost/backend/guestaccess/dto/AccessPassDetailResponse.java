package com.casahost.backend.guestaccess.dto;

import com.casahost.backend.guestaccess.entity.AccessPassStatus;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;
import java.util.List;

@Value
@Builder
public class AccessPassDetailResponse {
    Long id;
    Long propertyId;
    GuestSummaryResponse guest;
    Instant validFrom;
    Instant validUntil;
    Long maxUses;
    long usesConsumed;
    AccessPassStatus effectiveStatus;
    List<AccessPointSummaryResponse> accessPoints;
    Instant revokedAt;
    Long revokedByUserId;
    String revocationReason;
    Long createdByUserId;
    Long version;
    Instant createdAt;
    Instant updatedAt;
}
