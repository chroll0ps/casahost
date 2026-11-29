package com.casahost.backend.guestaccess.dto;

import com.casahost.backend.guestaccess.entity.AccessCredential;
import com.casahost.backend.guestaccess.entity.AccessCredentialStatus;
import com.casahost.backend.guestaccess.entity.AccessCredentialType;
import lombok.Builder;
import lombok.Value;

import java.time.Instant;

/** Safe credential metadata. Secret hashes and one-time secrets are never exposed. */
@Value
@Builder
public class AccessCredentialResponse {
    Long id;
    Long propertyId;
    Long accessPassId;
    AccessCredentialType type;
    AccessCredentialStatus status;
    String publicIdentifier;
    Long createdByUserId;
    Instant createdAt;
    Instant revokedAt;
    Long revokedByUserId;
    String revocationReason;
    Instant lockedUntil;

    public static AccessCredentialResponse from(AccessCredential credential) {
        return AccessCredentialResponse.builder()
                .id(credential.getId())
                .propertyId(credential.getPropertyId())
                .accessPassId(credential.getAccessPassId())
                .type(credential.getType())
                .status(credential.getStatus())
                .publicIdentifier(credential.getPublicIdentifier())
                .createdByUserId(credential.getCreatedByUserId())
                .createdAt(credential.getCreatedAt())
                .revokedAt(credential.getRevokedAt())
                .revokedByUserId(credential.getRevokedByUserId())
                .revocationReason(credential.getRevocationReason())
                .lockedUntil(credential.getLockedUntil())
                .build();
    }
}
