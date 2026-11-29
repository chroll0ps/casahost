package com.casahost.backend.users.entity;

public enum Role {
    SUPER_ADMIN,
    OPERATIONS_ADMIN,
    TECHNICAL_ADMIN,
    ADMIN,
    VIP_OWNER,
    OWNER,
    USER,
    PROVIDER;

    public boolean isAdministrative() {
        return this == SUPER_ADMIN || this == OPERATIONS_ADMIN || this == TECHNICAL_ADMIN || this == ADMIN;
    }
}
