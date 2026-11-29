package com.casahost.backend.properties.entity;

public enum PropertyRole {
    OWNER,
    OWNER_PRIMARY,
    OWNER_FAMILY,
    PROPERTY_MANAGER,
    MAINTENANCE_TECH,
    SECURITY_OFFICER;

    public boolean isEligibleForOwnerWeb() {
        return this == OWNER || this == OWNER_PRIMARY || this == OWNER_FAMILY;
    }
}
