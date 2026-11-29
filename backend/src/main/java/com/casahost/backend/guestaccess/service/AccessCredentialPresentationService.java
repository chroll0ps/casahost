package com.casahost.backend.guestaccess.service;

import com.casahost.backend.guestaccess.dto.AccessAuthorizationResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/** Resolves a credential, then delegates the resolved Pass to frozen G2. */
@Service
@RequiredArgsConstructor
public class AccessCredentialPresentationService {

    private final AccessCredentialVerificationService verificationService;
    private final AccessAuthorizationService authorizationService;

    public AccessAuthorizationResponse present(PresentCredentialCommand command) {
        ResolvedAccessCredential resolved = verificationService.verify(command);
        AccessAuthorizationResult result = authorizationService.authorize(new AuthorizeAccessCommand(
                command.propertyId(), command.accessPointId(), resolved.accessPassId(),
                command.accessRequestId(), command.correlationId(), command.requesterUserId()));
        return AccessAuthorizationResponse.from(result.attempt(), result.replayed());
    }
}
