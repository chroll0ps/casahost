package com.casahost.backend.guestaccess.entity;

public enum AccessDenialReason {
    PASS_NOT_YET_ACTIVE,
    PASS_EXPIRED,
    PASS_REVOKED,
    PASS_EXHAUSTED,
    GUEST_ARCHIVED,
    ACCESS_POINT_INACTIVE,
    ACCESS_POINT_NOT_ALLOWED,
    ACCESS_PASS_NOT_FOUND
}
