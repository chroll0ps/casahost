package com.casahost.backend.execution.event;

/**
 * Server-side classification of the optional requestId on a device STATE.
 * Missing and invalid correlation are intentionally distinct from a trusted
 * command correlation so later automation cannot infer an origin.
 */
public enum DeviceStateCorrelationStatus {
    CORRELATED,
    UNCORRELATED,
    INVALID_CORRELATION
}
