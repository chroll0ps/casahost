package com.casahost.backend.ml.data;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Reads the non-secret capture environment once for deterministic stamping. */
@Component
public class DataEnvironmentProvider {
    private final DataEnvironment environment;

    public DataEnvironmentProvider(
            @Value("${casahost.data.environment:UNKNOWN}") String configuredEnvironment) {
        this.environment = DataEnvironment.parse(configuredEnvironment);
    }

    public DataEnvironment current() {
        return environment;
    }
}
