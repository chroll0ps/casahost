package com.casahost.backend.e2e;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ApplicationSecretConfigTest {
    @Test
    void packagedApplicationHasNoUsableCredentialFallback() throws IOException {
        try (var stream = getClass().getResourceAsStream("/application.properties")) {
            if (stream == null) throw new IllegalStateException("APPLICATION_PROPERTIES_MISSING");
            List<String> lines = new String(stream.readAllBytes(), StandardCharsets.UTF_8).lines().toList();
            assertEquals(List.of("spring.datasource.password=${CASAHOST_DB_PASSWORD}"),
                    lines.stream().filter(line -> line.startsWith("spring.datasource.password=")).toList());
            assertEquals(List.of("casahost.jwt.secret=${CASAHOST_JWT_SECRET}"),
                    lines.stream().filter(line -> line.startsWith("casahost.jwt.secret=")).toList());
            assertEquals(List.of("casahost.mqtt.username=${CASAHOST_MQTT_USERNAME:}"),
                    lines.stream().filter(line -> line.startsWith("casahost.mqtt.username=")).toList());
            assertEquals(List.of("casahost.mqtt.password=${CASAHOST_MQTT_PASSWORD:}"),
                    lines.stream().filter(line -> line.startsWith("casahost.mqtt.password=")).toList());
        }
    }
}
