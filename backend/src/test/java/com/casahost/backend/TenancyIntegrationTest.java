package com.casahost.backend;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.tenants.dto.TenantSummaryDto;
import com.casahost.backend.tenants.entity.*;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.tenants.repository.TenantRepository;
import com.casahost.backend.tenants.service.TenantService;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

public class TenancyIntegrationTest extends BaseIntegrationTest {

    @Autowired
    private TenantRepository tenantRepository;

    @Autowired
    private TenantMembershipRepository tenantMembershipRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private TenantService tenantService;

    @Autowired
    private com.casahost.backend.devices.repository.ControllableDeviceRepository controllableDeviceRepository;

    @Autowired
    private com.casahost.backend.devices.repository.ControllerNodeRepository controllerNodeRepository;

    @Autowired
    private com.casahost.backend.properties.repository.PropertyRepository propertyRepository;

    private User testUser;
    private Tenant tenantA;
    private Tenant tenantB;

    @BeforeEach
    void setUp() {
        controllableDeviceRepository.deleteAll();
        controllerNodeRepository.deleteAll();
        propertyRepository.deleteAll();
        tenantMembershipRepository.deleteAll();
        tenantRepository.deleteAll();
        userRepository.deleteAll();

        tenantA = tenantRepository.save(Tenant.builder()
                .id("tenant-alpha-01")
                .name("Alpha Luxury Group")
                .code("ALPHA-01")
                .tier(TenantTier.ENTERPRISE)
                .status(TenantStatus.ACTIVE)
                .build());

        tenantB = tenantRepository.save(Tenant.builder()
                .id("tenant-beta-02")
                .name("Beta Estates")
                .code("BETA-02")
                .tier(TenantTier.BOUTIQUE)
                .status(TenantStatus.ACTIVE)
                .build());

        testUser = userRepository.save(User.builder()
                .firstName("Karim")
                .lastName("Alami")
                .email("karim.alami@example.com")
                .password("encoded_pass")
                .role(Role.VIP_OWNER)
                .build());
    }

    @Test
    @DisplayName("User with active membership can access assigned tenant")
    void testActiveMembershipResolution() {
        tenantMembershipRepository.save(TenantMembership.builder()
                .userId(testUser.getId())
                .tenantId(tenantA.getId())
                .role(TenantRole.TENANT_ADMIN)
                .status(MembershipStatus.ACTIVE)
                .build());

        List<TenantSummaryDto> summaries = tenantService.getTenantSummariesForUser(testUser.getId());
        assertThat(summaries).hasSize(1);
        assertThat(summaries.get(0).getId()).isEqualTo("tenant-alpha-01");
        assertThat(summaries.get(0).getRole()).isEqualTo(TenantRole.TENANT_ADMIN);

        // Validation passes
        tenantService.validateTenantMembership(testUser.getId(), tenantA.getId());
    }

    @Test
    @DisplayName("Cross-tenant access without membership is rejected with CROSS_TENANT error")
    void testCrossTenantIsolation() {
        tenantMembershipRepository.save(TenantMembership.builder()
                .userId(testUser.getId())
                .tenantId(tenantA.getId())
                .role(TenantRole.MEMBER)
                .status(MembershipStatus.ACTIVE)
                .build());

        assertThatThrownBy(() -> tenantService.validateTenantMembership(testUser.getId(), tenantB.getId()))
                .isInstanceOf(CustomException.class)
                .hasMessageContaining("active membership in tenant");
    }

    @Test
    @DisplayName("Revoked or suspended tenant membership is rejected")
    void testRevokedMembershipDenied() {
        tenantMembershipRepository.save(TenantMembership.builder()
                .userId(testUser.getId())
                .tenantId(tenantA.getId())
                .role(TenantRole.MEMBER)
                .status(MembershipStatus.REVOKED)
                .build());

        assertThatThrownBy(() -> tenantService.validateTenantMembership(testUser.getId(), tenantA.getId()))
                .isInstanceOf(CustomException.class)
                .hasMessageContaining("active membership in tenant");
    }
}
