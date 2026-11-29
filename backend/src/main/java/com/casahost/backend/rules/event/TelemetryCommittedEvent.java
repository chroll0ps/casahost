package com.casahost.backend.rules.event;

import java.time.Instant;

/**
 * Internal event raised after a device telemetry transaction commits.  The
 * raw payload is retained so the evaluator can apply the same envelope
 * contract used by the MQTT ingestion path without exposing credentials or
 * transport metadata.
 */
public record TelemetryCommittedEvent(Long propertyId,
                                      Long deviceId,
                                      String deviceKey,
                                      String telemetryJson,
                                      Instant ingestedAt) {
}
