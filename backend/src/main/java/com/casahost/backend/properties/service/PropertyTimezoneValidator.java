package com.casahost.backend.properties.service;

import com.casahost.backend.common.exception.CustomException;
import org.springframework.http.HttpStatus;

import java.time.DateTimeException;
import java.time.ZoneId;

/** Canonical validation for the optional property-local IANA timezone. */
public final class PropertyTimezoneValidator {
    private PropertyTimezoneValidator() { }

    public static String normalize(String value) {
        if (value == null || value.isBlank()) return null;
        String normalized = value.trim();
        try {
            // Available zone IDs deliberately exclude fixed offsets such as
            // +01:00, keeping DST and IANA rule semantics intact.
            if (!ZoneId.getAvailableZoneIds().contains(normalized)) {
                throw new DateTimeException("Not an IANA zone");
            }
            return normalized;
        } catch (DateTimeException invalid) {
            throw new CustomException("Timezone must be a valid IANA Zone ID", HttpStatus.UNPROCESSABLE_ENTITY,
                    "INVALID_PROPERTY_TIMEZONE");
        }
    }
}
