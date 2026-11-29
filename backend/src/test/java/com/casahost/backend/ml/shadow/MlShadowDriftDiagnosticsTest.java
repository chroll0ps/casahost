package com.casahost.backend.ml.shadow;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

class MlShadowDriftDiagnosticsTest {
    @Test
    void doesNotClaimDriftWithoutEnoughSignal() {
        assertEquals(MlShadowDriftStatus.INSUFFICIENT_DATA,
                MlShadowDriftDiagnostics.compare(Map.of("TURN_ON", 2L), Map.of("TURN_ON", 1d), 10));
        assertEquals(MlShadowDriftStatus.NO_SIGNAL,
                MlShadowDriftDiagnostics.compare(Map.of("TURN_ON", 10L), Map.of(), 10));
    }
}
