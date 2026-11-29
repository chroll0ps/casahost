package com.casahost.backend.guestaccess.dto;

import com.casahost.backend.guestaccess.entity.AccessDecision;
import com.casahost.backend.guestaccess.entity.AccessDenialReason;
import com.casahost.backend.guestaccess.entity.PhysicalOutcome;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

@Value
@Builder
public class AccessAttemptDetailResponse {
    Long id;
    Long propertyId;
    Long accessPointId;
    AccessPointSummaryResponse accessPoint;
    Long guestId;
    GuestSummaryResponse guest;
    Long accessPassId;
    String accessRequestId;
    Instant attemptedAt;
    AccessDecision decision;
    AccessDenialReason denialReason;
    PhysicalOutcome physicalOutcome;
    String correlationId;
    Instant completedAt;
    Instant createdAt;
}
