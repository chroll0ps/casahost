package com.casahost.backend.ml.data;

/**
 * Application environment stamped on newly captured ML data.  Historical
 * rows are intentionally UNKNOWN unless their provenance can be proven.
 */
public enum DataEnvironment {
    PRODUCTION,
    DEVELOPMENT,
    TEST,
    UNKNOWN;

    public static DataEnvironment parse(String value) {
        if (value == null || value.isBlank()) return UNKNOWN;
        try {
            return valueOf(value.trim().toUpperCase(java.util.Locale.ROOT));
        } catch (IllegalArgumentException ignored) {
            return UNKNOWN;
        }
    }
}
