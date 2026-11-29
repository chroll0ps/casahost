package com.casahost.backend.e2e;

import org.junit.jupiter.api.Test;
import org.springframework.boot.SpringApplication;
import org.springframework.mock.env.MockEnvironment;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class E2eLocalMqttPolicyTest {
    @Test
    void onlyExplicitExactLoopbackBrokerMayBeEnabled() {
        assertTrue(E2eLocalMqttPolicy.permits(false, false, "tcp://127.0.0.1:1"));
        assertTrue(E2eLocalMqttPolicy.permits(true, true, E2eLocalMqttPolicy.BROKER));
        assertFalse(E2eLocalMqttPolicy.permits(true, false, E2eLocalMqttPolicy.BROKER));
        assertFalse(E2eLocalMqttPolicy.permits(true, true, "tcp://localhost:18884"));
        assertFalse(E2eLocalMqttPolicy.permits(true, true, "tcp://127.0.0.1:1883"));
        assertFalse(E2eLocalMqttPolicy.permits(true, true, "ssl://cluster.hivemq.cloud:8883"));
        assertFalse(E2eLocalMqttPolicy.permits(false, false, "ssl://cluster.hivemq.cloud:8883"));
    }

    @Test
    void earliestEnvironmentGuardKeepsOptInAndDestinationBoundaries() {
        var guard = new E2eEnvironmentSafetyPostProcessor();
        var safe = baseEnvironment()
                .withProperty("casahost.mqtt.enabled", "true")
                .withProperty("casahost.e2e.local-mqtt-simulator.enabled", "true")
                .withProperty("casahost.mqtt.broker", E2eLocalMqttPolicy.BROKER);
        assertDoesNotThrow(() -> guard.postProcessEnvironment(safe, new SpringApplication()));

        var noOptIn = baseEnvironment()
                .withProperty("casahost.mqtt.enabled", "true")
                .withProperty("casahost.mqtt.broker", E2eLocalMqttPolicy.BROKER);
        assertThrows(IllegalStateException.class,
                () -> guard.postProcessEnvironment(noOptIn, new SpringApplication()));

        var remote = baseEnvironment()
                .withProperty("casahost.mqtt.enabled", "true")
                .withProperty("casahost.e2e.local-mqtt-simulator.enabled", "true")
                .withProperty("casahost.mqtt.broker", "ssl://cluster.hivemq.cloud:8883");
        assertThrows(IllegalStateException.class,
                () -> guard.postProcessEnvironment(remote, new SpringApplication()));
    }

    private MockEnvironment baseEnvironment() {
        var environment = new MockEnvironment()
                .withProperty("casahost.e2e.enabled", "true")
                .withProperty("spring.datasource.url", "jdbc:postgresql://127.0.0.1:5432/casahost_r144_test");
        environment.setActiveProfiles("e2e");
        return environment;
    }
}
