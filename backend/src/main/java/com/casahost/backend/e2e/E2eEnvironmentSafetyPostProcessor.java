package com.casahost.backend.e2e;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.Ordered;
import org.springframework.core.env.ConfigurableEnvironment;

import java.util.Arrays;
import java.util.Locale;

/**
 * Earliest E2E guard: rejects production destinations before DataSource,
 * Flyway, MQTT or any other infrastructure bean can open a connection.
 */
public final class E2eEnvironmentSafetyPostProcessor implements EnvironmentPostProcessor, Ordered {
    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        boolean e2e = Arrays.stream(environment.getActiveProfiles()).anyMatch("e2e"::equalsIgnoreCase)
                || "true".equalsIgnoreCase(environment.getProperty("casahost.e2e.enabled", "false"));
        if (!e2e) return;
        String url = lower(environment.getProperty("spring.datasource.url", ""));
        String broker = lower(environment.getProperty("casahost.mqtt.broker", ""));
        boolean mqttEnabled = Boolean.parseBoolean(environment.getProperty("casahost.mqtt.enabled", "true"));
        boolean localSimulatorEnabled = Boolean.parseBoolean(environment.getProperty(
                "casahost.e2e.local-mqtt-simulator.enabled", "false"));
        if (url.isBlank() || containsProduction(url)
                || !E2eLocalMqttPolicy.permits(mqttEnabled, localSimulatorEnabled, broker)) {
            throw new IllegalStateException("E2E startup rejected a production or live infrastructure destination");
        }
    }

    private boolean containsProduction(String value) {
        return value.contains("supabase") || value.contains("pooler") || value.contains("aws-0")
                || value.contains("hivemq") || value.contains("mqtt.casahost") || value.contains("mosquitto")
                || value.contains("production");
    }

    private String lower(String value) { return value == null ? "" : value.toLowerCase(Locale.ROOT); }
    @Override public int getOrder() { return Ordered.HIGHEST_PRECEDENCE; }
}
