package com.casahost.backend;

import com.casahost.backend.devices.dto.AdminControllableDeviceRequest;
import com.casahost.backend.devices.dto.AdminControllerNodeRequest;
import com.casahost.backend.devices.dto.AdminDeviceCapabilityDto;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ControllerNodeType;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.entity.ValueType;
import com.casahost.backend.execution.controller.AdminDeviceBindingController;
import com.casahost.backend.properties.dto.AdminPropertyRequest;
import com.casahost.backend.properties.dto.AdminPropertyResponse;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.entity.PropertyType;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.rooms.dto.AdminRoomRequest;
import com.casahost.backend.rooms.entity.RoomType;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.Tenant;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.entity.TenantRole;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.tenants.repository.TenantRepository;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.hamcrest.Matchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@AutoConfigureMockMvc
public class AdminPropertyActivationTest extends BaseIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private TenantRepository tenantRepository;

    @Autowired
    private TenantMembershipRepository tenantMembershipRepository;

    @Autowired
    private PropertyRepository propertyRepository;

    private User adminUser;
    private User ownerUser;
    private String tenantId = "tenant-activation-test";

    @Autowired
    private com.casahost.backend.execution.repository.DeviceControllerBindingRepository deviceControllerBindingRepository;

    @Autowired
    private com.casahost.backend.devices.repository.ControllableDeviceRepository controllableDeviceRepository;

    @Autowired
    private com.casahost.backend.devices.repository.ControllerNodeRepository controllerNodeRepository;

    @Autowired
    private com.casahost.backend.rooms.repository.RoomRepository roomRepository;

    @BeforeEach
    void setUp() {
        deviceControllerBindingRepository.deleteAll();
        controllableDeviceRepository.deleteAll();
        controllerNodeRepository.deleteAll();
        roomRepository.deleteAll();
        propertyRepository.deleteAll();
        tenantMembershipRepository.deleteAll();
        userRepository.deleteAll();

        adminUser = userRepository.save(User.builder()
                .firstName("Admin")
                .lastName("Activation")
                .email("admin.act@casahost.com")
                .password("encoded_pass")
                .role(Role.ADMIN)
                .build());

        ownerUser = userRepository.save(User.builder()
                .firstName("Owner")
                .lastName("Casablanca")
                .email("owner.casa@casahost.com")
                .password("encoded_pass")
                .role(Role.VIP_OWNER)
                .build());

        if (!tenantRepository.existsById(tenantId)) {
            tenantRepository.save(Tenant.builder()
                    .id(tenantId)
                    .name("Tenant Activation")
                    .code("ACT")
                    .tier(com.casahost.backend.tenants.entity.TenantTier.ENTERPRISE)
                    .status(com.casahost.backend.tenants.entity.TenantStatus.ACTIVE)
                    .build());
        }

        tenantMembershipRepository.save(TenantMembership.builder()
                .userId(ownerUser.getId())
                .tenantId(tenantId)
                .role(TenantRole.MEMBER)
                .status(MembershipStatus.ACTIVE)
                .build());
    }

    @Autowired
    private com.casahost.backend.users.service.UserService userService;

    @Test
    @WithMockUser(username = "admin.act@casahost.com", roles = {"ADMIN"})
    @DisplayName("Creating Independent Owner provisions dedicated Tenant and Property inherits that exact Tenant")
    void testIndependentOwnerCreatesNewTenantAndPropertyInheritsTenant() throws Exception {
        com.casahost.backend.auth.dto.RegisterRequest regReq = com.casahost.backend.auth.dto.RegisterRequest.builder()
                .firstName("CASAHOST")
                .lastName("Client Test")
                .email("clienttest@casahost.com")
                .password("pass123")
                .role(Role.OWNER)
                .clientAccountMode("NEW_CLIENT")
                .clientAccountName("CASAHOST Client Test Account")
                .build();

        com.casahost.backend.users.dto.UserResponse createdUser = userService.createUser(regReq);
        Long newOwnerId = createdUser.getId();

        List<TenantMembership> memberships = tenantMembershipRepository.findByUserIdAndStatus(newOwnerId, MembershipStatus.ACTIVE);
        org.assertj.core.api.Assertions.assertThat(memberships).hasSize(1);
        TenantMembership m = memberships.get(0);
        org.assertj.core.api.Assertions.assertThat(m.getTenantId()).startsWith("tenant-client-");
        org.assertj.core.api.Assertions.assertThat(m.getRole()).isEqualTo(TenantRole.MEMBER);

        Tenant tenant = tenantRepository.findById(m.getTenantId()).orElseThrow();
        org.assertj.core.api.Assertions.assertThat(tenant.getName()).isEqualTo("CASAHOST Client Test Account");

        AdminPropertyRequest propReq = AdminPropertyRequest.builder()
                .name("Villa Client Test")
                .type(PropertyType.VILLA)
                .address("Boulevard d'Anfa")
                .city("Casablanca")
                .country("Morocco")
                .ownerId(newOwnerId)
                .status(PropertyStatus.INACTIVE)
                .build();

        mockMvc.perform(post("/api/admin/properties")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(propReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.tenantId", is(m.getTenantId())));
    }

    @Test
    @WithMockUser(username = "admin.act@casahost.com", roles = {"ADMIN"})
    @DisplayName("Creating Owner provisions active TenantMembership enabling immediate Property creation")
    void testOwnerCreationProvisionsTenantMembership() throws Exception {
        com.casahost.backend.auth.dto.RegisterRequest regReq = com.casahost.backend.auth.dto.RegisterRequest.builder()
                .firstName("New")
                .lastName("Owner")
                .email("newowner@casahost.com")
                .password("pass123")
                .phone("+212600000000")
                .address("Gauthier, Casablanca")
                .role(Role.OWNER)
                .build();

        com.casahost.backend.users.dto.UserResponse createdUser = userService.createUser(regReq);
        Long newOwnerId = createdUser.getId();

        List<TenantMembership> memberships = tenantMembershipRepository.findByUserIdAndStatus(newOwnerId, MembershipStatus.ACTIVE);
        org.assertj.core.api.Assertions.assertThat(memberships).hasSize(1);

        AdminPropertyRequest propReq = AdminPropertyRequest.builder()
                .name("New Owner Villa")
                .type(PropertyType.VILLA)
                .address("Boulevard d'Anfa")
                .city("Casablanca")
                .country("Morocco")
                .ownerId(newOwnerId)
                .status(PropertyStatus.INACTIVE)
                .build();

        mockMvc.perform(post("/api/admin/properties")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(propReq)))
                .andExpect(status().isCreated());
    }

    @Test
    @WithMockUser(username = "admin.act@casahost.com", roles = {"ADMIN"})
    @DisplayName("Property creation derives tenantId from owner membership when tenantId is omitted")
    void testServerSideTenantDerivation() throws Exception {
        AdminPropertyRequest propReq = AdminPropertyRequest.builder()
                .name("Villa Derived Tenant")
                .type(PropertyType.VILLA)
                .address("Boulevard d'Anfa")
                .city("Casablanca")
                .country("Morocco")
                .ownerId(ownerUser.getId())
                .status(PropertyStatus.INACTIVE)
                .build();

        mockMvc.perform(post("/api/admin/properties")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(propReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.tenantId", is(tenantId)));
    }

    @Test
    @WithMockUser(username = "admin.act@casahost.com", roles = {"ADMIN"})
    @DisplayName("Property creation rejects owner with no active tenant membership")
    void testZeroTenantOwnerRejection() throws Exception {
        User orphanOwner = userRepository.save(User.builder()
                .firstName("Orphan")
                .lastName("Owner")
                .email("orphan@casahost.com")
                .password("encoded_pass")
                .role(Role.VIP_OWNER)
                .build());

        AdminPropertyRequest propReq = AdminPropertyRequest.builder()
                .name("Villa Orphan")
                .type(PropertyType.VILLA)
                .address("Boulevard d'Anfa")
                .city("Casablanca")
                .country("Morocco")
                .ownerId(orphanOwner.getId())
                .status(PropertyStatus.INACTIVE)
                .build();

        mockMvc.perform(post("/api/admin/properties")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(propReq)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", is("OWNER_HAS_NO_ACTIVE_TENANT")));
    }

    @Test
    @WithMockUser(username = "admin.act@casahost.com", roles = {"ADMIN"})
    @DisplayName("Activation Readiness returns incomplete blockers and 409 Conflict on premature activation")
    void testIncompleteReadinessAndBlockedActivation() throws Exception {
        // 1. Create Inactive Property
        AdminPropertyRequest propReq = AdminPropertyRequest.builder()
                .tenantId(tenantId)
                .name("Villa Incomplete")
                .type(PropertyType.VILLA)
                .address("Boulevard d'Anfa")
                .city("Casablanca")
                .country("Morocco")
                .ownerId(ownerUser.getId())
                .status(PropertyStatus.INACTIVE)
                .build();

        String propStr = mockMvc.perform(post("/api/admin/properties")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(propReq)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();

        AdminPropertyResponse prop = objectMapper.readValue(propStr, AdminPropertyResponse.class);
        Long propId = prop.getId();

        // 2. Query Readiness -> Should be configurationReady: false with blockers
        mockMvc.perform(get("/api/admin/properties/" + propId + "/activation-readiness"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.configurationReady", is(false)))
                .andExpect(jsonPath("$.operationalReady", is(false)))
                .andExpect(jsonPath("$.blockers", hasSize(greaterThan(0))));

        // 3. Attempt Activation -> Should return 409 Conflict
        mockMvc.perform(post("/api/admin/properties/" + propId + "/activate"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", is("ACTIVATION_BLOCKED")));
    }

    @Test
    @WithMockUser(username = "admin.act@casahost.com", roles = {"ADMIN"})
    @DisplayName("Complete Technical Commissioning enables Configuration Readiness and Property Activation")
    void testFullCommissioningAndActivation() throws Exception {
        // 1. Create Property
        AdminPropertyRequest propReq = AdminPropertyRequest.builder()
                .tenantId(tenantId)
                .name("Villa Casablanca Complete")
                .type(PropertyType.VILLA)
                .address("Gauthier")
                .city("Casablanca")
                .country("Morocco")
                .ownerId(ownerUser.getId())
                .status(PropertyStatus.INACTIVE)
                .build();

        String propStr = mockMvc.perform(post("/api/admin/properties")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(propReq)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();

        AdminPropertyResponse prop = objectMapper.readValue(propStr, AdminPropertyResponse.class);
        Long propId = prop.getId();

        // 2. Add Room: Bedroom
        AdminRoomRequest roomReq = AdminRoomRequest.builder()
                .name("Master Bedroom")
                .type(RoomType.BEDROOM)
                .build();

        String roomStr = mockMvc.perform(post("/api/admin/properties/" + propId + "/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(roomReq)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        Long roomId = objectMapper.readTree(roomStr).get("id").asLong();

        // 3. Add ControllerNode: A1 (RASPBERRY_PI)
        AdminControllerNodeRequest ctrlReq = AdminControllerNodeRequest.builder()
                .name("Bedroom Controller A1")
                .controllerType(ControllerNodeType.RASPBERRY_PI)
                .roomId(roomId)
                .build();

        String ctrlStr = mockMvc.perform(post("/api/admin/properties/" + propId + "/controller-nodes")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(ctrlReq)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        Long ctrlId = objectMapper.readTree(ctrlStr).get("data").get("id").asLong();

        // 4. Add ControllableDevice: Light
        AdminDeviceCapabilityDto cap = AdminDeviceCapabilityDto.builder()
                .capabilityCode(CapabilityCode.TURN_ON)
                .valueType(ValueType.ACTION)
                .build();

        AdminControllableDeviceRequest devReq = AdminControllableDeviceRequest.builder()
                .displayName("Bedroom Light")
                .deviceType(DeviceType.LIGHT)
                .roomId(roomId)
                .controllerNodeId(ctrlId)
                .capabilities(List.of(cap))
                .build();

        String devStr = mockMvc.perform(post("/api/admin/properties/" + propId + "/devices")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(devReq)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        Long devId = objectMapper.readTree(devStr).get("data").get("id").asLong();

        // 5. Add DeviceControllerBinding: RELAY
        AdminDeviceBindingController.BindingRequest bindReq = new AdminDeviceBindingController.BindingRequest();
        bindReq.setBindingType("RELAY");
        bindReq.setBindingConfig("{\"channel\":1}");

        mockMvc.perform(put("/api/admin/devices/" + devId + "/binding")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(bindReq)))
                .andExpect(status().isOk());

        // 6. Query Readiness -> Should be configurationReady: true, readinessScore: 100
        mockMvc.perform(get("/api/admin/properties/" + propId + "/activation-readiness"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.configurationReady", is(true)))
                .andExpect(jsonPath("$.readinessScore", is(100)));

        // 7. Activate Property -> Should succeed and status become ACTIVE
        mockMvc.perform(post("/api/admin/properties/" + propId + "/activate"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("ACTIVE")));
    }
}
