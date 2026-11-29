package com.casahost.backend.guestaccess.service;

import com.casahost.backend.guestaccess.entity.AccessCredentialType;

/** Non-secret result of credential verification, suitable for G2 delegation. */
public record ResolvedAccessCredential(
        Long credentialId,
        AccessCredentialType type,
        Long accessPassId
) {
}
