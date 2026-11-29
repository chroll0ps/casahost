package com.casahost.backend.e2e;

import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.ResultSet;
import java.util.Locale;

/** Fail-closed guard preventing the E2E profile from touching a live database. */
@Component
@Profile("e2e")
@RequiredArgsConstructor
public class E2eSafetyValidator {
    private final DataSource dataSource;

    @Value("${casahost.e2e.enabled:false}")
    private boolean enabled;

    @Value("${casahost.e2e.access-key:}")
    private String accessKey;

    @Value("${casahost.e2e.database-name:casahost_r144_test}")
    private String expectedDatabase;

    @Value("${casahost.mqtt.enabled:true}")
    private boolean mqttEnabled;

    @Value("${casahost.mqtt.broker:}")
    private String mqttBroker;

    @Value("${casahost.e2e.local-mqtt-simulator.enabled:false}")
    private boolean localMqttSimulatorEnabled;

    @Value("${casahost.data.environment:}")
    private String dataEnvironment;

    @Value("${spring.datasource.url:}")
    private String datasourceUrl;

    @PostConstruct
    void validate() {
        if (!enabled) {
            throw new IllegalStateException("E2E profile requires casahost.e2e.enabled=true");
        }
        if (accessKey == null || accessKey.isBlank()) {
            throw new IllegalStateException("E2E profile requires a non-empty casahost.e2e.access-key");
        }
        if (!"TEST".equalsIgnoreCase(dataEnvironment)) {
            throw new IllegalStateException("E2E profile requires casahost.data.environment=TEST");
        }
        if (!E2eLocalMqttPolicy.permits(mqttEnabled, localMqttSimulatorEnabled, mqttBroker)) {
            throw new IllegalStateException("E2E profile must disable production MQTT");
        }
        String configuredUrl = datasourceUrl == null ? "" : datasourceUrl.toLowerCase(Locale.ROOT);
        if (configuredUrl.isBlank() || configuredUrl.contains("supabase") || configuredUrl.contains("pooler")
                || configuredUrl.contains("aws-0") || configuredUrl.contains("production")) {
            throw new IllegalStateException("E2E datasource configuration points at a production destination");
        }
        try (Connection connection = dataSource.getConnection()) {
            String database = connection.getCatalog();
            String schema = connection.getSchema();
            String url = connection.getMetaData().getURL();
            String normalizedUrl = url == null ? "" : url.toLowerCase(Locale.ROOT);
            if (expectedDatabase == null || expectedDatabase.isBlank()
                    || database == null || !expectedDatabase.equals(database)
                    || schema == null || !"public".equals(schema)
                    || normalizedUrl.contains("supabase")
                    || normalizedUrl.contains("pooler")
                    || normalizedUrl.contains("aws-0")) {
                throw new IllegalStateException("E2E datasource safety check failed");
            }
            try (ResultSet resultSet = connection.createStatement()
                    .executeQuery("select current_database(), current_schema()")) {
                if (!resultSet.next() || !expectedDatabase.equals(resultSet.getString(1))
                        || !"public".equals(resultSet.getString(2))) {
                    throw new IllegalStateException("E2E datasource identity check failed");
                }
            }
        } catch (Exception exception) {
            if (exception instanceof IllegalStateException illegalStateException) {
                throw illegalStateException;
            }
            throw new IllegalStateException("E2E datasource safety check failed", exception);
        }
    }

    private boolean isProductionBroker(String broker) {
        String normalized = broker == null ? "" : broker.toLowerCase(Locale.ROOT);
        return normalized.contains("hivemq") || normalized.contains("mqtt.casahost")
                || normalized.contains("mosquitto") || normalized.contains("production");
    }
}
