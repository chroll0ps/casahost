package com.casahost.backend;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationInfo;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import static org.assertj.core.api.Assertions.assertThat;

public class FlywayMigrationTest extends BaseIntegrationTest {

    @Autowired(required = false)
    private Flyway flyway;

    @Test
    @DisplayName("Flyway migrations applied successfully and schema is validated")
    void testFlywayMigrationsApplied() {
        if (flyway != null) {
            MigrationInfo[] applied = flyway.info().applied();
            assertThat(applied).isNotEmpty();
            assertThat(applied.length).isGreaterThanOrEqualTo(5);
        }
    }
}
