package com.casahost.backend.ml.gateway;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertTrue;

class MlPseudonymizerTest {
    @Test
    void pseudonymsAreStableAndDoNotContainOperationalIdAsAPathToken() {
        MlPseudonymizer pseudonymizer = new MlPseudonymizer("");
        String first = pseudonymizer.property(42L);
        String second = pseudonymizer.property(42L);
        assertTrue(first.startsWith("pro_"));
        assertTrue(first.equals(second));
        assertTrue(first.matches("pro_[0-9a-f]{24}"));
    }
}
