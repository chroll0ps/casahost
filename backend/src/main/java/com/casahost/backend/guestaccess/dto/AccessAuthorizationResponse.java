package com.casahost.backend.guestaccess.dto;

import com.casahost.backend.guestaccess.entity.AccessDecision;
import com.casahost.backend.guestaccess.entity.AccessDenialReason;
import com.casahost.backend.guestaccess.entity.AccessAttempt;
import com.casahost.backend.guestaccess.entity.PhysicalOutcome;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

@Value
@Builder
public class AccessAuthorizationResponse {
    Long attemptId;
    String accessRequestId;
    AccessDecision decision;
    AccessDenialReason denialReason;
    Instant attemptedAt;
    PhysicalOutcome physicalOutcome;
    boolean replayed;

    public static AccessAuthorizationResponse from(AccessAttempt attempt, boolean replayed) {
        return AccessAuthorizationResponse.builder()
                .attemptId(attempt.getId())
                .accessRequestId(attempt.getAccessRequestId())
                .decision(attempt.getDecision())
                .denialReason(attempt.getDenialReason())
                .attemptedAt(attempt.getAttemptedAt())
                .physicalOutcome(attempt.getPhysicalOutcome())
                .replayed(replayed)
                .build();
    }
}
