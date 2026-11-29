package com.casahost.backend.ml.shadow;

import java.util.Map;

/** Small, dependency-free V1 drift diagnostic. It never retrains or promotes a model. */
public final class MlShadowDriftDiagnostics {
    private MlShadowDriftDiagnostics() { }

    public static MlShadowDriftStatus compare(Map<String, Long> current, Map<String, Double> reference,
                                               long minimumObservations) {
        if (current == null || current.values().stream().mapToLong(Long::longValue).sum() < minimumObservations) {
            return MlShadowDriftStatus.INSUFFICIENT_DATA;
        }
        if (reference == null || reference.isEmpty()) return MlShadowDriftStatus.NO_SIGNAL;
        long total = current.values().stream().mapToLong(Long::longValue).sum();
        double maxDelta = 0d;
        for (String key : current.keySet()) {
            maxDelta = Math.max(maxDelta, Math.abs((double) current.getOrDefault(key, 0L) / total
                    - reference.getOrDefault(key, 0d)));
        }
        return maxDelta >= 0.25d ? MlShadowDriftStatus.POTENTIAL_DRIFT : MlShadowDriftStatus.NO_SIGNAL;
    }
}
