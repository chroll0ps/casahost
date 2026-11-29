package com.casahost.backend.e2e;

import java.util.Locale;

/** Allows the isolated E2E profile to reach only its explicitly opted-in loopback broker. */
public final class E2eLocalMqttPolicy {
    public static final String BROKER = "tcp://127.0.0.1:18884";

    private E2eLocalMqttPolicy() { }

    public static boolean permits(boolean mqttEnabled, boolean localSimulatorEnabled, String broker) {
        String normalized = broker == null ? "" : broker.trim().toLowerCase(Locale.ROOT);
        if (mqttEnabled) {
            return localSimulatorEnabled && BROKER.equals(normalized);
        }
        return !normalized.contains("hivemq") && !normalized.contains("mqtt.casahost")
                && !normalized.contains("mosquitto") && !normalized.contains("production");
    }
}
