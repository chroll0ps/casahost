package com.casahost.backend.guestaccess.service;

import com.casahost.backend.guestaccess.entity.AccessPass;
import com.casahost.backend.guestaccess.entity.AccessPassStatus;
import org.springframework.stereotype.Component;

import java.time.Instant;

@Component
public class AccessPassStatusResolver {

    public AccessPassStatus resolve(AccessPass pass, Instant now) {
        if (pass.getRevokedAt() != null) {
            return AccessPassStatus.REVOKED;
        }
        if (pass.getMaxUses() != null && pass.getUsesConsumed() >= pass.getMaxUses()) {
            return AccessPassStatus.EXHAUSTED;
        }
        if (now.isBefore(pass.getValidFrom())) {
            return AccessPassStatus.SCHEDULED;
        }
        if (!now.isBefore(pass.getValidUntil())) {
            return AccessPassStatus.EXPIRED;
        }
        return AccessPassStatus.ACTIVE;
    }
}
