package com.casahost.backend.guestaccess.dto;

import com.casahost.backend.guestaccess.entity.AccessCredentialStatus;
import com.casahost.backend.guestaccess.entity.AccessCredentialType;
import lombok.Builder;
import lombok.Getter;

import java.time.Instant;

/** Returned only by successful QR create/rotate operations. */
@Getter
@Builder
public class AccessCredentialQrSecretResponse {
    private final Long id;
    private final Long propertyId;
    private final Long accessPassId;
    private final AccessCredentialType type;
    private final AccessCredentialStatus status;
    private final String publicIdentifier;
    private final Instant createdAt;
    private final String qrPresentation;
}
