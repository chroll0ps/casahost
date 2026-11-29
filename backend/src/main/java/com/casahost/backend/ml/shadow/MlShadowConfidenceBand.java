package com.casahost.backend.ml.shadow;

public record MlShadowConfidenceBand(long count, long resolved, long correct, Double accuracy) {
}
