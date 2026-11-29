package com.casahost.backend.execution.entity;

/** Durable origin metadata used to keep Assistant actions out of manual-Owner learning labels. */
public enum DeviceCommandOrigin {
    OWNER,
    ASSISTANT,
    SYSTEM
}
