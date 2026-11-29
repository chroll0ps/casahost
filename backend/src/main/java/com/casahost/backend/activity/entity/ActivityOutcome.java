package com.casahost.backend.activity.entity;

/** Normalized outcome vocabulary independent from source-domain statuses. */
public enum ActivityOutcome {
    RUNNING,
    COMPLETED,
    PARTIAL,
    FAILED,
    SKIPPED
}
