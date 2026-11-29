package com.casahost.backend.execution.event;

/**
 * Safe, bounded origin hint carried by a controller STATE envelope.
 * UNKNOWN preserves compatibility with older controllers that do not send a
 * reason and never grants command provenance by itself.
 */
public enum DeviceStateReason {
    COMMAND,
    BOOT_SYNC,
    EXTERNAL,
    UNKNOWN
}
