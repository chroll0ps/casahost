package com.casahost.backend.guestaccess;

import com.casahost.backend.guestaccess.entity.AccessPass;
import com.casahost.backend.guestaccess.entity.AccessPassStatus;
import com.casahost.backend.guestaccess.service.AccessPassStatusResolver;
import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertEquals;

class AccessPassStatusResolverTest {

    private final AccessPassStatusResolver resolver = new AccessPassStatusResolver();
    private final Instant from = Instant.parse("2026-01-01T10:00:00Z");
    private final Instant until = Instant.parse("2026-01-02T10:00:00Z");

    @Test
    void resolvesAbsoluteValidityBoundaries() {
        AccessPass pass = pass();
        assertEquals(AccessPassStatus.SCHEDULED, resolver.resolve(pass, from.minusSeconds(1)));
        assertEquals(AccessPassStatus.ACTIVE, resolver.resolve(pass, from));
        assertEquals(AccessPassStatus.ACTIVE, resolver.resolve(pass, from.plusSeconds(1)));
        assertEquals(AccessPassStatus.EXPIRED, resolver.resolve(pass, until));
        assertEquals(AccessPassStatus.EXPIRED, resolver.resolve(pass, until.plusSeconds(1)));
    }

    @Test
    void revocationAndExhaustionTakePrecedence() {
        AccessPass exhausted = pass();
        exhausted.setMaxUses(1L);
        exhausted.setUsesConsumed(1L);
        assertEquals(AccessPassStatus.EXHAUSTED, resolver.resolve(exhausted, from));

        exhausted.setRevokedAt(from);
        assertEquals(AccessPassStatus.REVOKED, resolver.resolve(exhausted, from));
    }

    private AccessPass pass() {
        return AccessPass.builder().validFrom(from).validUntil(until).build();
    }
}
