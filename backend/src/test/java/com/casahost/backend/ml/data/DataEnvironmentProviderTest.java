package com.casahost.backend.ml.data;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class DataEnvironmentProviderTest {
    @Test
    void invalidEnvironmentFailsClosedToUnknown() {
        assertEquals(DataEnvironment.UNKNOWN, new DataEnvironmentProvider("not-a-real-environment").current());
        assertEquals(DataEnvironment.PRODUCTION, new DataEnvironmentProvider("production").current());
    }
}
