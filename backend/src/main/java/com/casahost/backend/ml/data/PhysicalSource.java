package com.casahost.backend.ml.data;

/** Physical origin of a controller observation, deliberately separate from application environment. */
public enum PhysicalSource {
    REAL_CONTROLLER,
    SIMULATOR,
    UNKNOWN
}
