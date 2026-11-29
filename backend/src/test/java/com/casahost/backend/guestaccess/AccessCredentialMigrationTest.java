package com.casahost.backend.guestaccess;

import com.casahost.backend.BaseIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

class AccessCredentialMigrationTest extends BaseIntegrationTest {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void v24CreatesAccessCredentialTableAndRequiredColumns() {
        Integer tableCount = jdbcTemplate.queryForObject(
                "select count(*) from information_schema.tables where upper(table_name) = 'ACCESS_CREDENTIALS'",
                Integer.class);
        Integer activeSlotColumns = jdbcTemplate.queryForObject(
                "select count(*) from information_schema.columns "
                        + "where upper(table_name) = 'ACCESS_CREDENTIALS' "
                        + "and upper(column_name) = 'ACTIVE_SLOT'",
                Integer.class);

        assertThat(tableCount).isEqualTo(1);
        assertThat(activeSlotColumns).isEqualTo(1);
    }

    @Test
    void v24CreatesSecurityChecksIndexesAndUniquenessConstraints() {
        Set<String> constraints = Set.copyOf(jdbcTemplate.queryForList(
                "select upper(constraint_name) from information_schema.table_constraints "
                        + "where upper(table_name) = 'ACCESS_CREDENTIALS'",
                String.class));
        Set<String> indexes = Set.copyOf(jdbcTemplate.queryForList(
                "select upper(index_name) from information_schema.indexes "
                        + "where upper(table_name) = 'ACCESS_CREDENTIALS'",
                String.class));

        assertThat(constraints).contains(
                "CK_ACCESS_CREDENTIAL_TYPE",
                "CK_ACCESS_CREDENTIAL_STATUS",
                "CK_ACCESS_CREDENTIAL_MATERIAL",
                "CK_ACCESS_CREDENTIAL_REVOCATION_STATE",
                "CK_ACCESS_CREDENTIAL_ACTIVE_SLOT",
                "CK_ACCESS_CREDENTIAL_QR_NO_LOCKOUT",
                "UK_ACCESS_CREDENTIAL_PROPERTY_PUBLIC_IDENTIFIER",
                "UK_ACCESS_CREDENTIAL_PROPERTY_QR_HASH",
                "UK_ACCESS_CREDENTIAL_ACTIVE_SLOT");
        assertThat(indexes).contains(
                "IDX_ACCESS_CREDENTIALS_PROPERTY_PASS_TYPE",
                "IDX_ACCESS_CREDENTIALS_PROPERTY_STATUS");
    }

    @Test
    void v24DoesNotCreatePlaintextCredentialColumns() {
        Integer plaintextColumns = jdbcTemplate.queryForObject(
                "select count(*) from information_schema.columns "
                        + "where upper(table_name) = 'ACCESS_CREDENTIALS' "
                        + "and upper(column_name) in ('PIN', 'QR', 'TOKEN', 'SECRET')",
                Integer.class);

        assertThat(plaintextColumns).isZero();
    }
}
