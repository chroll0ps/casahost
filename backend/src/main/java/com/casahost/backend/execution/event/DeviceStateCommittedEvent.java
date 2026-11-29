package com.casahost.backend.execution.event;

import java.time.Instant;

/**
 * Immutable internal snapshot published by a committed device STATE update.
 * State values are bounded canonical JSON objects; the raw envelope is kept
 * separately only for the backward-compatible Owner SSE payload.
 */
public record DeviceStateCommittedEvent(
        Long propertyId,
        Long roomId,
        Long deviceId,
        String deviceKey,
        Long controllerId,
        String controllerKey,
        String previousStateJson,
        String currentStateJson,
        long stateRevision,
        boolean stateChanged,
        String rawStatePayload,
        Instant committedAt,
        DeviceStateProvenance provenance,
        DeviceStateReason stateReason) {

    /** Compatibility constructor for existing internal callers/tests. */
    public DeviceStateCommittedEvent(
            Long propertyId,
            Long roomId,
            Long deviceId,
            String deviceKey,
            Long controllerId,
            String controllerKey,
            String previousStateJson,
            String currentStateJson,
            long stateRevision,
            boolean stateChanged,
            String rawStatePayload,
            Instant committedAt) {
        this(propertyId, roomId, deviceId, deviceKey, controllerId, controllerKey,
                previousStateJson, currentStateJson, stateRevision, stateChanged,
                rawStatePayload, committedAt, DeviceStateProvenance.uncorrelated(), DeviceStateReason.UNKNOWN);
    }

    /** Compatibility constructor for C2B-3A callers that already supplied provenance. */
    public DeviceStateCommittedEvent(
            Long propertyId,
            Long roomId,
            Long deviceId,
            String deviceKey,
            Long controllerId,
            String controllerKey,
            String previousStateJson,
            String currentStateJson,
            long stateRevision,
            boolean stateChanged,
            String rawStatePayload,
            Instant committedAt,
            DeviceStateProvenance provenance) {
        this(propertyId, roomId, deviceId, deviceKey, controllerId, controllerKey,
                previousStateJson, currentStateJson, stateRevision, stateChanged,
                rawStatePayload, committedAt, provenance, DeviceStateReason.UNKNOWN);
    }

    public DeviceStateCommittedEvent {
        if (provenance == null) {
            provenance = DeviceStateProvenance.uncorrelated();
        }
        if (stateReason == null) {
            stateReason = DeviceStateReason.UNKNOWN;
        }
        if (propertyId == null || deviceId == null || deviceKey == null || deviceKey.isBlank()) {
            throw new IllegalArgumentException("Device state identity is required");
        }
        if (stateRevision < 1) {
            throw new IllegalArgumentException("Device state revision is invalid");
        }
        if (currentStateJson == null || currentStateJson.isBlank()) {
            throw new IllegalArgumentException("Current device state is required");
        }
        if (rawStatePayload == null || rawStatePayload.isBlank()) {
            throw new IllegalArgumentException("Raw device state payload is required");
        }
        if (rawStatePayload.length() > 2000 || currentStateJson.length() > 2000
                || (previousStateJson != null && previousStateJson.length() > 2000)) {
            throw new IllegalArgumentException("Device state payload is too large");
        }
    }
}
