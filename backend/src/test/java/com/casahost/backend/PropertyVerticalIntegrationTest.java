package com.casahost.backend;

import com.casahost.backend.auth.dto.EntitlementProvisionRequest;
import com.casahost.backend.auth.entity.EntitlementStatus;
import com.casahost.backend.auth.service.AuthService;
import com.casahost.backend.devices.entity.Device;
import com.casahost.backend.devices.repository.DeviceRepository;
import com.casahost.backend.properties.dto.AdminPropertyRequest;
import com.casahost.backend.properties.dto.AdminPropertyResponse;
import com.casahost.backend.properties.dto.PropertyMembershipRequest;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.entity.PropertyType;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.rooms.dto.AdminRoomRequest;
import com.casahost.backend.rooms.entity.RoomType;
import com.casahost.backend.rooms.repository.RoomRepository;
import com.casahost.backend.tenants.entity.Tenant;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.entity.TenantRole;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.tenants.repository.TenantRepository;
import com.casahost.backend.tenants.service.TenantService;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

import static org.hamcrest.Matchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@AutoConfigureMockMvc
public class PropertyVerticalIntegrationTest extends BaseIntegrationTest {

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

    @Autowired
    private PropertyMembershipRepository propertyMembershipRepository;

    @Autowired
    private RoomRepository roomRepository;

    @Autowired
    private DeviceRepository deviceRepository;

    @Autowired
    private TenantService tenantService;

    @Autowired
    private AuthService authService;

    private User adminUser;
    private User ownerA;
    private User ownerB;
    private String tenantAId = "tenant-test-alpha";
    private String tenantBId = "tenant-test-beta";

    @Autowired
    private com.casahost.backend.devices.repository.ControllableDeviceRepository controllableDeviceRepository;

    @Autowired
    private com.casahost.backend.devices.repository.ControllerNodeRepository controllerNodeRepository;

    @BeforeEach
    void setUp() {
        controllableDeviceRepository.deleteAll();
        controllerNodeRepository.deleteAll();
        deviceRepository.deleteAll();
        roomRepository.deleteAll();
        propertyMembershipRepository.deleteAll();
        propertyRepository.deleteAll();
        tenantMembershipRepository.deleteAll();
        userRepository.deleteAll();

        // 1. Create Admin
        adminUser = userRepository.save(User.builder()
                .firstName("Admin")
                .lastName("User")
                .email("admin.prop@casahost.com")
                .password("encoded_pass")
                .role(Role.ADMIN)
                .build());

        // 2. Create Owner A and Owner B
        ownerA = userRepository.save(User.builder()
                .firstName("Owner")
                .lastName("Alpha")
                .email("owner.alpha@casahost.com")
                .password("encoded_pass")
                .role(Role.VIP_OWNER)
                .build());

        ownerB = userRepository.save(User.builder()
                .firstName("Owner")
                .lastName("Beta")
                .email("owner.beta@casahost.com")
                .password("encoded_pass")
                .role(Role.VIP_OWNER)
                .build());

        // 3. Provision Tenants
        if (!tenantRepository.existsById(tenantAId)) {
            tenantRepository.save(Tenant.builder().id(tenantAId).name("Tenant Alpha").code("ALPHA").tier(com.casahost.backend.tenants.entity.TenantTier.ENTERPRISE).status(com.casahost.backend.tenants.entity.TenantStatus.ACTIVE).build());
        }
        if (!tenantRepository.existsById(tenantBId)) {
            tenantRepository.save(Tenant.builder().id(tenantBId).name("Tenant Beta").code("BETA").tier(com.casahost.backend.tenants.entity.TenantTier.ENTERPRISE).status(com.casahost.backend.tenants.entity.TenantStatus.ACTIVE).build());
        }

        // 4. Provision TenantMemberships
        tenantMembershipRepository.save(TenantMembership.builder().userId(ownerA.getId()).tenantId(tenantAId).role(TenantRole.MEMBER).status(MembershipStatus.ACTIVE).build());
        tenantMembershipRepository.save(TenantMembership.builder().userId(ownerB.getId()).tenantId(tenantBId).role(TenantRole.MEMBER).status(MembershipStatus.ACTIVE).build());

        // 5. Provision Owner Portal Entitlements
        authService.provisionOwnerEntitlement(EntitlementProvisionRequest.builder().userId(ownerA.getId()).tenantId(null).status(EntitlementStatus.ACTIVE).build(), "corr-5");
        authService.provisionOwnerEntitlement(EntitlementProvisionRequest.builder().userId(ownerB.getId()).tenantId(null).status(EntitlementStatus.ACTIVE).build(), "corr-6");
    }

    @Test
    @WithMockUser(username = "admin.prop@casahost.com", roles = {"ADMIN"})
    @DisplayName("25C-1: Admin creates Property and Rooms for Tenant Alpha")
    void testAdminCreatePropertyAndRooms() throws Exception {
        AdminPropertyRequest propReq = AdminPropertyRequest.builder()
                .tenantId(tenantAId)
                .name("Villa Oceanic Casablanca")
                .type(PropertyType.VILLA)
                .address("Boulevard de la Corniche")
                .city("Casablanca")
                .country("Morocco")
                .ownerId(ownerA.getId())
                .status(PropertyStatus.ACTIVE)
                .build();

        String propResponse = mockMvc.perform(post("/api/admin/properties")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(propReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.name", is("Villa Oceanic Casablanca")))
                .andExpect(jsonPath("$.tenantId", is(tenantAId)))
                .andReturn().getResponse().getContentAsString();

        AdminPropertyResponse createdProp = objectMapper.readValue(propResponse, AdminPropertyResponse.class);
        Long propId = createdProp.getId();

        // Create Room 1: Living Room
        AdminRoomRequest room1Req = AdminRoomRequest.builder()
                .name("Grand Salon")
                .type(RoomType.LIVING_ROOM)
                .boxId("BOX_OCEANIC_01")
                .build();

        mockMvc.perform(post("/api/admin/properties/" + propId + "/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(room1Req)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.name", is("Grand Salon")))
                .andExpect(jsonPath("$.propertyId", is(propId.intValue())));

        // Assign Owner A via PropertyMembership
        PropertyMembershipRequest memReq = PropertyMembershipRequest.builder()
                .userId(ownerA.getId())
                .role(PropertyRole.OWNER_PRIMARY)
                .status(MembershipStatus.ACTIVE)
                .build();

        mockMvc.perform(post("/api/admin/properties/" + propId + "/memberships")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(memReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.userId", is(ownerA.getId().intValue())))
                .andExpect(jsonPath("$.role", is("OWNER_PRIMARY")));
    }

    @Test
    @WithMockUser(username = "owner.alpha@casahost.com", roles = {"VIP_OWNER"})
    @DisplayName("25C-2: Authorized Owner A accesses Property & Rooms; Cross-Tenant Owner B is Denied")
    void testOwnerAccessAndMultiTenantIsolation() throws Exception {
        // Admin seeds Property A + Membership for Owner A
        AdminPropertyResponse propA = createPropertyHelper(tenantAId, "Villa Alpha", PropertyStatus.ACTIVE);
        assignMembershipHelper(propA.getId(), ownerA.getId(), PropertyRole.OWNER_PRIMARY);
        Long roomAId = createRoomHelper(propA.getId(), "Suite Alpha", RoomType.BEDROOM);

        // Admin seeds Property B + Membership for Owner B
        AdminPropertyResponse propB = createPropertyHelper(tenantBId, "Villa Beta", PropertyStatus.ACTIVE);
        assignMembershipHelper(propB.getId(), ownerB.getId(), PropertyRole.OWNER_PRIMARY);
        Long roomBId = createRoomHelper(propB.getId(), "Suite Beta", RoomType.BEDROOM);

        // 1. Owner A calls GET /api/owner/properties -> Sees Villa Alpha ONLY
        mockMvc.perform(get("/api/owner/properties"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].name", is("Villa Alpha")));

        // 2. Owner A calls GET /api/owner/rooms -> Sees Suite Alpha ONLY
        mockMvc.perform(get("/api/owner/rooms"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].name", is("Suite Alpha")));

        // 3. Owner A tries to access Property B directly -> Returns HTTP 404 (Safe enumeration protection)
        mockMvc.perform(get("/api/owner/properties/" + propB.getId()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code", is("PROPERTY_NOT_FOUND")));

        // 4. Owner A tries to access Room B directly -> Returns HTTP 404 (Safe enumeration protection)
        mockMvc.perform(get("/api/owner/rooms/" + roomBId))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code", is("ROOM_NOT_FOUND")));
    }

    @Test
    @WithMockUser(username = "owner.alpha@casahost.com", roles = {"VIP_OWNER"})
    @DisplayName("25C-3: Legacy owner_id without active PropertyMembership returns ACCESS DENIED")
    void testLegacyOwnerIdWithoutMembershipDenied() throws Exception {
        // Create property where legacy owner_id == ownerA.getId(), BUT NO PropertyMembership created for ownerA
        AdminPropertyResponse prop = createPropertyHelper(tenantAId, "Legacy Villa", PropertyStatus.ACTIVE);
        // Set owner_id manually
        var p = propertyRepository.findById(prop.getId()).orElseThrow();
        p.setOwnerId(ownerA.getId());
        propertyRepository.save(p);

        // Owner A requests /api/owner/properties -> Excludes Legacy Villa because no PropertyMembership exists!
        mockMvc.perform(get("/api/owner/properties"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(0)));

        // Direct request returns 404
        mockMvc.perform(get("/api/owner/properties/" + prop.getId()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code", is("PROPERTY_NOT_FOUND")));
    }

    @Test
    @WithMockUser(username = "admin.prop@casahost.com", roles = {"ADMIN"})
    @DisplayName("25C-4: Room deletion blocked with 409 Conflict if hardware devices reference room")
    void testRoomDeleteSafetyWithDevices() throws Exception {
        AdminPropertyResponse prop = createPropertyHelper(tenantAId, "Smart Villa", PropertyStatus.ACTIVE);
        Long roomId = createRoomHelper(prop.getId(), "Smart Salon", RoomType.LIVING_ROOM);

        // Add device referencing roomId
        deviceRepository.save(Device.builder()
                .name("Smart Light")
                .type("LIGHT")
                .housingId(prop.getId())
                .roomId(roomId)
                .status("OFF")
                .build());

        // Attempt room deletion -> Expect 409 Conflict
        mockMvc.perform(delete("/api/admin/properties/" + prop.getId() + "/rooms/" + roomId))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", is("ROOM_REFERENCED_BY_DEVICES")));
    }

    @Test
    @WithMockUser(username = "owner.alpha@casahost.com", roles = {"VIP_OWNER"})
    @DisplayName("25C-5: INACTIVE property is excluded from Owner list and direct access returns 404")
    void testInactivePropertyPolicy() throws Exception {
        AdminPropertyResponse prop = createPropertyHelper(tenantAId, "Inactive Villa", PropertyStatus.INACTIVE);
        assignMembershipHelper(prop.getId(), ownerA.getId(), PropertyRole.OWNER_PRIMARY);

        mockMvc.perform(get("/api/owner/properties"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(0)));

        mockMvc.perform(get("/api/owner/properties/" + prop.getId()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code", is("PROPERTY_NOT_FOUND")));
    }

    @Test
    @WithMockUser(username = "owner.alpha@casahost.com", roles = {"VIP_OWNER"})
    @DisplayName("25C-6: Multi-property Owner A retrieves aggregate Rooms across multiple properties in single request")
    void testMultiPropertyOwnerRoomsAggregate() throws Exception {
        // Admin seeds Property A (Room A1, Room A2) for Owner A
        AdminPropertyResponse propA = createPropertyHelper(tenantAId, "Villa Alpha 1", PropertyStatus.ACTIVE);
        assignMembershipHelper(propA.getId(), ownerA.getId(), PropertyRole.OWNER_PRIMARY);
        createRoomHelper(propA.getId(), "Room A1", RoomType.BEDROOM);
        createRoomHelper(propA.getId(), "Room A2", RoomType.LIVING_ROOM);

        // Admin seeds Property B (Room B1) for Owner A
        AdminPropertyResponse propB = createPropertyHelper(tenantAId, "Villa Alpha 2", PropertyStatus.ACTIVE);
        assignMembershipHelper(propB.getId(), ownerA.getId(), PropertyRole.OWNER_PRIMARY);
        createRoomHelper(propB.getId(), "Room B1", RoomType.BEDROOM);

        // Owner A calls GET /api/owner/rooms -> Receives exactly 3 rooms (A1, A2, B1) in ONE request
        mockMvc.perform(get("/api/owner/rooms"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(3)))
                .andExpect(jsonPath("$[*].name", containsInAnyOrder("Room A1", "Room A2", "Room B1")));
    }

    // Helper methods
    private AdminPropertyResponse createPropertyHelper(String tenantId, String name, PropertyStatus status) {
        var p = propertyRepository.save(com.casahost.backend.properties.entity.Property.builder()
                .tenantId(tenantId)
                .name(name)
                .type(PropertyType.VILLA)
                .address("123 Test St")
                .city("Casablanca")
                .country("Morocco")
                .status(status)
                .ownerId(0L)
                .build());

        return com.casahost.backend.properties.dto.AdminPropertyResponse.builder()
                .id(p.getId())
                .tenantId(p.getTenantId())
                .name(p.getName())
                .type(p.getType())
                .address(p.getAddress())
                .city(p.getCity())
                .country(p.getCountry())
                .status(p.getStatus())
                .build();
    }

    private void assignMembershipHelper(Long propertyId, Long userId, PropertyRole role) {
        propertyMembershipRepository.save(com.casahost.backend.properties.entity.PropertyMembership.builder()
                .userId(userId)
                .propertyId(String.valueOf(propertyId))
                .role(role)
                .status(MembershipStatus.ACTIVE)
                .build());
    }

    private Long createRoomHelper(Long propertyId, String name, RoomType type) {
        return roomRepository.save(com.casahost.backend.rooms.entity.Room.builder()
                .propertyId(propertyId)
                .name(name)
                .type(type)
                .build()).getId();
    }
}
