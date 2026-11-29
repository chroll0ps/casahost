package com.casahost.backend.guestaccess.service;

import com.casahost.backend.guestaccess.entity.AccessCredentialType;

/** Trusted presentation command created by the guarded development adapter. */
public record PresentCredentialCommand(
        Long propertyId,
        Long accessPointId,
        AccessCredentialType credentialType,
        String publicIdentifier,
        String pin,
        String qrToken,
        String accessRequestId,
        String correlationId,
        Long requesterUserId
) {
}
