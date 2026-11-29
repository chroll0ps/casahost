package com.casahost.backend.guestaccess.entity;

/** Physical delivery is deliberately not attempted in G2. */
public enum PhysicalOutcome {
    NOT_ATTEMPTED,
    PENDING,
    SUCCESS,
    FAILED,
    TIMEOUT,
    UNAVAILABLE
}
