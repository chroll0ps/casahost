package com.casahost.backend.e2e;

import com.casahost.backend.auth.entity.DeviceEnrollmentStatus;
import com.casahost.backend.auth.entity.DeviceType;
import com.casahost.backend.auth.entity.EntitlementStatus;
import com.casahost.backend.auth.entity.OwnerPortalEntitlement;
import com.casahost.backend.auth.entity.TrustedDevice;
import com.casahost.backend.auth.repository.OwnerPortalEntitlementRepository;
import com.casahost.backend.auth.repository.TrustedDeviceRepository;
import com.casahost.backend.common.security.AuthenticatedPrincipal;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.ControllerNodeType;
import com.casahost.backend.devices.entity.ControllerStatus;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.execution.entity.BindingType;
import com.casahost.backend.execution.entity.ControllerAvailability;
import com.casahost.backend.execution.entity.ControllerOperationalState;
import com.casahost.backend.execution.entity.DeviceControllerBinding;
import com.casahost.backend.execution.repository.ControllerOperationalStateRepository;
import com.casahost.backend.execution.repository.DeviceControllerBindingRepository;
import com.casahost.backend.ml.data.PhysicalSource;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.entity.PropertyType;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.permissions.entity.PermissionEffect;
import com.casahost.backend.permissions.entity.PermissionStatus;
import com.casahost.backend.permissions.entity.UserDevicePermission;
import com.casahost.backend.permissions.repository.UserDevicePermissionRepository;
import com.casahost.backend.recommendations.entity.Recommendation;
import com.casahost.backend.recommendations.entity.RecommendationFeedbackEvent;
import com.casahost.backend.recommendations.entity.RecommendationStatus;
import com.casahost.backend.recommendations.entity.RecommendationType;
import com.casahost.backend.recommendations.repository.RecommendationFeedbackEventRepository;
import com.casahost.backend.recommendations.repository.RecommendationRepository;
import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.casahost.backend.rules.entity.RuleValueType;
import com.casahost.backend.rules.repository.RuleRepository;
import com.casahost.backend.rooms.entity.Room;
import com.casahost.backend.rooms.entity.RoomType;
import com.casahost.backend.rooms.repository.RoomRepository;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.scenes.entity.SceneAction;
import com.casahost.backend.scenes.repository.SceneRepository;
import com.casahost.backend.schedules.entity.Schedule;
import com.casahost.backend.schedules.entity.ScheduleRecurrenceType;
import com.casahost.backend.schedules.repository.ScheduleRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.Tenant;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.entity.TenantRole;
import com.casahost.backend.tenants.entity.TenantStatus;
import com.casahost.backend.tenants.entity.TenantTier;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.tenants.repository.TenantRepository;
import com.casahost.backend.users.entity.Role;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.casahost.backend.auth.service.AuthService;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.recommendations.dto.RecommendationResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.core.Ordered;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

/** Deterministic, isolated R14.4 fixture data. Loaded only by the e2e profile. */
@Component
@Profile("e2e")
@Order(Ordered.LOWEST_PRECEDENCE)
@RequiredArgsConstructor
public class E2eFixtureBootstrap implements org.springframework.boot.CommandLineRunner {
    public static final String OWNER_EMAIL = "e2e-owner@casahost.test";
    public static final String TENANT_ID = "e2e-r144-tenant";
    public static final String PREFIX = "E2E R144 ";
    public static final String TIMEZONE = "Europe/Paris";

    private final UserRepository userRepository;
    private final TenantRepository tenantRepository;
    private final TenantMembershipRepository tenantMembershipRepository;
    private final PropertyRepository propertyRepository;
    private final PropertyMembershipRepository propertyMembershipRepository;
    private final UserDevicePermissionRepository userDevicePermissionRepository;
    private final OwnerPortalEntitlementRepository entitlementRepository;
    private final TrustedDeviceRepository trustedDeviceRepository;
    private final RoomRepository roomRepository;
    private final ControllableDeviceRepository deviceRepository;
    private final ControllerNodeRepository controllerNodeRepository;
    private final ControllerOperationalStateRepository controllerOperationalStateRepository;
    private final DeviceControllerBindingRepository deviceControllerBindingRepository;
    private final SceneRepository sceneRepository;
    private final ScheduleRepository scheduleRepository;
    private final RecommendationRepository recommendationRepository;
    private final RecommendationFeedbackEventRepository feedbackRepository;
    private final RuleRepository ruleRepository;
    private final PasswordEncoder passwordEncoder;
    private final E2eOwnerCodeMailbox mailbox;
    private final DeviceSseEmitterService sseEmitterService;

    @Value("${casahost.e2e.enabled:false}")
    private boolean enabled;

    private User owner;
    private Property propertyA;
    private Property propertyB;
    private Room roomA;
    private Room uniqueActionRoomA;
    private Room uniqueBedroomRoomA;
    private ControllableDevice deviceA;
    private ControllableDevice secondLightA;
    private ControllableDevice officeLightA;
    private ControllableDevice curtainA;
    private ControllableDevice airConditionerA;
    private ControllableDevice uniqueBedroomLightA;
    private ControllableDevice restrictedLightA;
    private ControllableDevice doorLockA;
    private ControllableDevice foreignLightB;
    private Scene sceneA;
    private Recommendation presented;
    private Recommendation accepted;
    private Recommendation dismissed;
    private Recommendation ignored;
    private Recommendation expired;
    private Recommendation existingSchedule;
    private Recommendation sse;
    private Recommendation propertyBRecommendation;

    @Override
    @Transactional
    public void run(String... args) {
        if (!enabled) {
            throw new IllegalStateException("E2E fixture bootstrap requires casahost.e2e.enabled=true");
        }
        resetAndSeed();
    }

    @Transactional
    public void resetAndSeed() {
        // R11 feedback is append-only and recommendation rows are referenced
        // by that audit table.  Reusing an existing isolated run is therefore
        // safer than pretending a destructive reset can erase history.
        if (loadExistingFixture()) {
            ensureSceneSimulatorBinding();
            ensureBlockedAssistantScene();
            ensureForeignAssistantRule();
            return;
        }
        resetFixtureRows();
        mailbox.clear();

        Tenant tenant = tenantRepository.save(Tenant.builder()
                .id(TENANT_ID).name("CASAHOST R14.4 E2E").code("E2E_R144")
                .tier(TenantTier.ENTERPRISE).status(TenantStatus.ACTIVE).build());
        owner = userRepository.save(User.builder()
                .firstName("E2E").lastName("Owner").email(OWNER_EMAIL)
                .password(passwordEncoder.encode("e2e-only-generated-secret"))
                .role(Role.OWNER).language("en").theme("light").notificationsEnabled(true).build());
        tenantMembershipRepository.save(TenantMembership.builder()
                .userId(owner.getId()).tenantId(tenant.getId()).role(TenantRole.MEMBER)
                .status(MembershipStatus.ACTIVE).build());
        entitlementRepository.save(OwnerPortalEntitlement.builder()
                .userId(owner.getId()).tenantId(TENANT_ID).status(EntitlementStatus.ACTIVE)
                .invitationReference("e2e-r144-invitation").invitationStatus("CONSUMED").build());
        trustedDeviceRepository.save(TrustedDevice.builder()
                .userId(owner.getId()).deviceName("R14.4 test browser bridge")
                .deviceType(DeviceType.PHONE).credentialFingerprint("e2e-r144-trusted-device")
                .status(DeviceEnrollmentStatus.ACTIVE).build());

        propertyA = saveProperty("Property A", "E2E Property A", owner.getId());
        propertyB = saveProperty("Property B", "E2E Property B", owner.getId());
        propertyMembershipRepository.save(PropertyMembership.builder()
                .userId(owner.getId()).propertyId(propertyA.getId().toString())
                .role(PropertyRole.OWNER_PRIMARY).status(MembershipStatus.ACTIVE).build());

        roomA = roomRepository.save(Room.builder().propertyId(propertyA.getId())
                .name(PREFIX + "Bedroom A").type(RoomType.BEDROOM).boxId("e2e-r144-box-a").build());
        uniqueActionRoomA = roomRepository.save(Room.builder().propertyId(propertyA.getId())
                .name(PREFIX + "Office A").type(RoomType.OTHER).boxId("e2e-wave1-office-a").build());
        uniqueBedroomRoomA = roomRepository.save(Room.builder().propertyId(propertyA.getId())
                .name(PREFIX + "Bedroom Unique A").type(RoomType.BEDROOM).boxId("e2e-mobile-bedroom-unique-a").build());
        Room roomB = roomRepository.save(Room.builder().propertyId(propertyB.getId())
                .name(PREFIX + "Bedroom B").type(RoomType.BEDROOM).boxId("e2e-r144-box-b").build());
        deviceA = saveDevice("e2e-r144-light-a", "E2E Light A", propertyA, roomA);
        secondLightA = saveDevice("e2e-wave1-light-b", "E2E Light B", propertyA, roomA);
        officeLightA = saveDevice("e2e-wave1-light-unique", "E2E Office Light A", propertyA, uniqueActionRoomA);
        curtainA = saveDevice("e2e-wave1-curtain-a", "E2E Curtain A", propertyA, roomA,
                com.casahost.backend.devices.entity.DeviceType.CURTAIN,
                List.of(CapabilityCode.OPEN, CapabilityCode.CLOSE, CapabilityCode.SET_POSITION));
        airConditionerA = saveDevice("e2e-wave1-ac-a", "E2E AC A", propertyA, roomA,
                com.casahost.backend.devices.entity.DeviceType.AIR_CONDITIONER,
                List.of(CapabilityCode.TURN_ON, CapabilityCode.TURN_OFF, CapabilityCode.SET_TEMPERATURE));
        uniqueBedroomLightA = saveDevice("e2e-mobile-light-unique-a", "E2E Light Unique A", propertyA,
                uniqueBedroomRoomA, com.casahost.backend.devices.entity.DeviceType.LIGHT,
                List.of(CapabilityCode.TURN_ON, CapabilityCode.TURN_OFF, CapabilityCode.SET_BRIGHTNESS));
        restrictedLightA = saveDevice("e2e-mobile-light-restricted-a", "E2E Restricted Light A", propertyA,
                uniqueBedroomRoomA);
        ensureRestrictedLightPermission();
        doorLockA = saveDevice("e2e-mobile-door-lock-a", "E2E Door Lock A", propertyA, roomA,
                com.casahost.backend.devices.entity.DeviceType.DOOR_LOCK,
                List.of(CapabilityCode.LOCK, CapabilityCode.UNLOCK));
        ControllableDevice deviceB = saveDevice("e2e-r144-light-b", "E2E Light B", propertyB, roomB);
        foreignLightB = saveDevice("e2e-mobile-foreign-light-b", "E2E Foreign Light B", propertyB, roomB);
        sceneA = saveScene(PREFIX + "Scene A", propertyA, deviceA);
        Scene sceneB = saveScene(PREFIX + "Scene B", propertyB, deviceB);

        Instant future = Instant.now().plusSeconds(86_400L * 30);
        Instant past = Instant.now().minusSeconds(86_400L);
        presented = saveRecommendation("PRESENTED", propertyA, deviceA, roomA, "19:00", RecommendationStatus.GENERATED, future);
        accepted = saveRecommendation("ACCEPT", propertyA, deviceA, roomA, "20:00", RecommendationStatus.GENERATED, future);
        dismissed = saveRecommendation("DISMISS", propertyA, deviceA, roomA, "21:00", RecommendationStatus.GENERATED, future);
        ignored = saveRecommendation("IGNORED", propertyA, deviceA, roomA, "22:00", RecommendationStatus.GENERATED, future);
        expired = saveRecommendation("EXPIRED", propertyA, deviceA, roomA, "23:00", RecommendationStatus.EXPIRED, past);
        existingSchedule = saveRecommendation("EXISTING_SCHEDULE", propertyA, deviceA, roomA, "07:30", RecommendationStatus.GENERATED, future);
        sse = saveRecommendation("SSE", propertyA, deviceA, roomA, "08:00", RecommendationStatus.GENERATED, future);
        propertyBRecommendation = saveRecommendation("PROPERTY_B", propertyB, deviceB, roomB, "09:00", RecommendationStatus.GENERATED, future);

        scheduleRepository.save(Schedule.builder()
                .property(propertyA).scene(sceneA).name(PREFIX + "Existing Schedule")
                .enabled(true).timezone(TIMEZONE).recurrenceType(ScheduleRecurrenceType.DAILY)
                .localTime(LocalTime.of(7, 30)).startDate(LocalDate.now()).createdByUser(owner).build());
        ensureSceneSimulatorBinding();
        ensureBlockedAssistantScene();
        ensureForeignAssistantRule();
    }

    /** E2E-only canonical scene preflight needs a simulation-classified ready controller. */
    private void ensureSceneSimulatorBinding() {
        ControllerNode node = controllerNodeRepository.findByControllerKey("e2e-assistant-scene-controller-a")
                .orElseGet(() -> controllerNodeRepository.save(ControllerNode.builder()
                        .controllerKey("e2e-assistant-scene-controller-a")
                        .name("E2E Assistant scene simulator")
                        .controllerType(ControllerNodeType.ESP32)
                        .physicalSource(PhysicalSource.SIMULATOR)
                        .propertyId(propertyA.getId())
                        .roomId(roomA.getId())
                        .status(ControllerStatus.ACTIVE)
                        .configurationVersion(1L)
                        .build()));
        if (!propertyA.getId().equals(node.getPropertyId()) || node.getPhysicalSource() != PhysicalSource.SIMULATOR)
            throw new IllegalStateException("E2E_SCENE_CONTROLLER_SCOPE_INVALID");
        bindLocalSimulatorDevice(node, deviceA, BindingType.RELAY, "{\"channel\":1}");
        bindLocalSimulatorDevice(node, curtainA, BindingType.MOTOR, "{\"channel\":2}");
        bindLocalSimulatorDevice(node, airConditionerA, BindingType.IR, "{\"channel\":3}");
        ControllerOperationalState state = controllerOperationalStateRepository.findByControllerNodeId(node.getId())
                .orElseGet(() -> ControllerOperationalState.builder().controllerNodeId(node.getId()).build());
        state.setAvailabilityStatus(ControllerAvailability.ONLINE);
        state.setAppliedConfigurationVersion(node.getConfigurationVersion());
        state.setLastSeenAt(Instant.now());
        controllerOperationalStateRepository.save(state);
    }

    private void bindLocalSimulatorDevice(ControllerNode node, ControllableDevice device,
                                          BindingType bindingType, String bindingConfig) {
        if (!node.getId().equals(device.getControllerNodeId())) {
            device.setControllerNodeId(node.getId());
            deviceRepository.save(device);
        }
        if (deviceControllerBindingRepository.findByControllableDeviceId(device.getId()).isEmpty()) {
            deviceControllerBindingRepository.save(DeviceControllerBinding.builder()
                    .controllableDeviceId(device.getId()).bindingType(bindingType)
                    .bindingConfig(bindingConfig).build());
        }
    }

    private void ensureBlockedAssistantScene() {
        String name = PREFIX + "Blocked Door Scene";
        boolean exists = sceneRepository.findAll().stream()
                .anyMatch(item -> propertyA.getId().equals(item.getProperty().getId()) && name.equals(item.getName()));
        if (exists) return;
        Scene blocked = Scene.builder().property(propertyA).name(name).active(true).createdBy(owner.getId()).build();
        blocked.replaceActions(List.of(
                SceneAction.builder().controllableDevice(deviceA).capabilityCode(CapabilityCode.TURN_ON)
                        .parametersJson("{}").executionOrder(1).enabled(true).build(),
                SceneAction.builder().controllableDevice(doorLockA).capabilityCode(CapabilityCode.UNLOCK)
                        .parametersJson("{}").executionOrder(2).enabled(true).build()));
        sceneRepository.save(blocked);
    }

    private void ensureForeignAssistantRule() {
        String name = PREFIX + "Foreign Rule B";
        if (ruleRepository.findAll().stream().anyMatch(item -> name.equals(item.getName()))) return;
        Scene sceneB = sceneRepository.findAll().stream()
                .filter(item -> propertyB.getId().equals(item.getProperty().getId())
                        && (PREFIX + "Scene B").equals(item.getName()))
                .findFirst().orElseThrow();
        ControllableDevice sourceB = deviceRepository.findByDeviceKey("e2e-r144-light-b").orElseThrow();
        ruleRepository.save(Rule.builder().property(propertyB).scene(sceneB).sourceDevice(sourceB)
                .name(name).enabled(false).triggerType(RuleTriggerType.DEVICE_STATE_CHANGED)
                .sourceField("power").comparisonOperator(RuleComparisonOperator.EQ)
                .comparisonValue("ON").valueType(RuleValueType.ENUM)
                .createdByUser(owner).build());
    }

    /**
     * Clears only resources created by the assistant runtime harness.  The
     * canonical R14 fixture rows and append-only recommendation evidence remain
     * untouched so the E2E reset cannot contaminate frozen product data.
     */
    @Transactional
    public void resetAssistantResources() {
        Instant now = Instant.now();
        scheduleRepository.findAll().stream()
                .filter(item -> item.getName() != null && item.getName().startsWith("Assistant schedule"))
                .forEach(item -> { item.setEnabled(false); item.setNextRunAt(null); item.setDeletedAt(now); });
        sceneRepository.findAll().stream()
                .filter(item -> item.getName() != null
                        && (item.getName().startsWith("Assistant schedule") || item.getName().startsWith("Bedtime")))
                .forEach(item -> { item.setActive(false); item.setDeletedAt(now); });
        scheduleRepository.flush();
        sceneRepository.flush();
    }

    private boolean loadExistingFixture() {
        owner = userRepository.findByEmail(OWNER_EMAIL).orElse(null);
        List<Property> properties = propertyRepository.findByTenantId(TENANT_ID);
        if (owner == null || properties.size() < 2) return false;
        propertyA = properties.stream().filter(item -> "E2E Property A".equals(item.getName())).findFirst().orElse(null);
        propertyB = properties.stream().filter(item -> "E2E Property B".equals(item.getName())).findFirst().orElse(null);
        if (propertyA == null || propertyB == null) return false;
        roomA = roomRepository.findByPropertyId(propertyA.getId()).stream()
                .filter(item -> item.getName().startsWith(PREFIX)).findFirst().orElse(null);
        List<ControllableDevice> devicesA = deviceRepository.findByPropertyId(propertyA.getId());
        deviceA = devicesA.stream().filter(item -> item.getDeviceKey().startsWith("e2e-r144-")).findFirst().orElse(null);
        secondLightA = deviceRepository.findByDeviceKey("e2e-wave1-light-b").orElse(null);
        if (secondLightA == null) {
            secondLightA = saveDevice("e2e-wave1-light-b", "E2E Light B", propertyA, roomA);
        }
        uniqueActionRoomA = roomRepository.findByPropertyId(propertyA.getId()).stream()
                .filter(item -> item.getName().startsWith(PREFIX + "Office A"))
                .findFirst().orElseGet(() -> roomRepository.save(Room.builder().propertyId(propertyA.getId())
                        .name(PREFIX + "Office A").type(RoomType.OTHER).boxId("e2e-wave1-office-a").build()));
        officeLightA = deviceRepository.findByDeviceKey("e2e-wave1-light-unique").orElse(null);
        if (officeLightA == null) officeLightA = saveDevice("e2e-wave1-light-unique", "E2E Office Light A", propertyA, uniqueActionRoomA);
        curtainA = deviceRepository.findByDeviceKey("e2e-wave1-curtain-a").orElse(null);
        airConditionerA = deviceRepository.findByDeviceKey("e2e-wave1-ac-a").orElse(null);
        if (curtainA == null) {
            curtainA = saveDevice("e2e-wave1-curtain-a", "E2E Curtain A", propertyA, roomA,
                    com.casahost.backend.devices.entity.DeviceType.CURTAIN,
                    List.of(CapabilityCode.OPEN, CapabilityCode.CLOSE, CapabilityCode.SET_POSITION));
        }
        if (airConditionerA == null) {
            airConditionerA = saveDevice("e2e-wave1-ac-a", "E2E AC A", propertyA, roomA,
                    com.casahost.backend.devices.entity.DeviceType.AIR_CONDITIONER,
                    List.of(CapabilityCode.TURN_ON, CapabilityCode.TURN_OFF, CapabilityCode.SET_TEMPERATURE));
        }
        uniqueBedroomRoomA = roomRepository.findByPropertyId(propertyA.getId()).stream()
                .filter(item -> (PREFIX + "Bedroom Unique A").equals(item.getName()))
                .findFirst().orElseGet(() -> roomRepository.save(Room.builder().propertyId(propertyA.getId())
                        .name(PREFIX + "Bedroom Unique A").type(RoomType.BEDROOM)
                        .boxId("e2e-mobile-bedroom-unique-a").build()));
        uniqueBedroomLightA = deviceRepository.findByDeviceKey("e2e-mobile-light-unique-a").orElse(null);
        if (uniqueBedroomLightA == null) uniqueBedroomLightA = saveDevice("e2e-mobile-light-unique-a",
                "E2E Light Unique A", propertyA, uniqueBedroomRoomA,
                com.casahost.backend.devices.entity.DeviceType.LIGHT,
                List.of(CapabilityCode.TURN_ON, CapabilityCode.TURN_OFF, CapabilityCode.SET_BRIGHTNESS));
        restrictedLightA = deviceRepository.findByDeviceKey("e2e-mobile-light-restricted-a").orElse(null);
        if (restrictedLightA == null) restrictedLightA = saveDevice("e2e-mobile-light-restricted-a",
                "E2E Restricted Light A", propertyA, uniqueBedroomRoomA);
        ensureRestrictedLightPermission();
        doorLockA = deviceRepository.findByDeviceKey("e2e-mobile-door-lock-a").orElse(null);
        if (doorLockA == null) doorLockA = saveDevice("e2e-mobile-door-lock-a", "E2E Door Lock A",
                propertyA, roomA, com.casahost.backend.devices.entity.DeviceType.DOOR_LOCK,
                List.of(CapabilityCode.LOCK, CapabilityCode.UNLOCK));
        foreignLightB = deviceRepository.findByDeviceKey("e2e-mobile-foreign-light-b").orElse(null);
        if (foreignLightB == null) {
            Room roomB = roomRepository.findByPropertyId(propertyB.getId()).stream()
                    .filter(item -> (PREFIX + "Bedroom B").equals(item.getName())).findFirst().orElseThrow();
            foreignLightB = saveDevice("e2e-mobile-foreign-light-b", "E2E Foreign Light B", propertyB, roomB);
        }
        sceneA = sceneRepository.findAll().stream().filter(item -> propertyA.getId().equals(item.getProperty().getId())
                && item.getName().startsWith(PREFIX)).findFirst().orElse(null);
        if (roomA == null || deviceA == null || sceneA == null) return false;
        presented = findRecommendation("presented");
        accepted = findRecommendation("accept");
        dismissed = findRecommendation("dismiss");
        ignored = findRecommendation("ignored");
        expired = findRecommendation("expired");
        existingSchedule = findRecommendation("existing_schedule");
        sse = findRecommendation("sse");
        propertyBRecommendation = findRecommendation("property_b");
        return presented != null && accepted != null && dismissed != null && ignored != null
                && expired != null && existingSchedule != null && sse != null && propertyBRecommendation != null;
    }

    private Recommendation findRecommendation(String key) {
        return recommendationRepository.findAll().stream()
                .filter(item -> ("e2e-r144-" + key).equals(item.getRecommendationKey()))
                .findFirst().orElse(null);
    }

    private Property saveProperty(String key, String name, Long ownerId) {
        return propertyRepository.save(Property.builder().tenantId(TENANT_ID).name(name)
                .type(PropertyType.VILLA).address(PREFIX + key).city("Paris").country("France")
                .status(PropertyStatus.ACTIVE).ownerId(ownerId).timezone(TIMEZONE).build());
    }

    private ControllableDevice saveDevice(String key, String name, Property property, Room room) {
        return saveDevice(key, name, property, room,
                com.casahost.backend.devices.entity.DeviceType.LIGHT,
                List.of(CapabilityCode.TURN_ON, CapabilityCode.TURN_OFF));
    }

    private ControllableDevice saveDevice(String key, String name, Property property, Room room,
                                          com.casahost.backend.devices.entity.DeviceType type,
                                          List<CapabilityCode> capabilityCodes) {
        ControllableDevice device = ControllableDevice.builder().deviceKey(key).displayName(name)
                .deviceType(type)
                .configurationStatus(ConfigurationStatus.ACTIVE).propertyId(property.getId()).roomId(room.getId())
                .capabilities(new ArrayList<>()).build();
        device.setCapabilities(new ArrayList<>(capabilityCodes.stream()
                .map(code -> DeviceCapability.builder().controllableDevice(device).capabilityCode(code).build())
                .toList()));
        return deviceRepository.save(device);
    }

    private void ensureRestrictedLightPermission() {
        UserDevicePermission permission = userDevicePermissionRepository
                .findByUserIdAndControllableDeviceId(owner.getId(), restrictedLightA.getId())
                .orElseGet(() -> UserDevicePermission.builder()
                        .user(owner).controllableDevice(restrictedLightA).build());
        permission.setViewEffect(PermissionEffect.ALLOW);
        permission.setControlEffect(PermissionEffect.DENY);
        permission.setStatus(PermissionStatus.ACTIVE);
        userDevicePermissionRepository.save(permission);
    }

    private Scene saveScene(String name, Property property, ControllableDevice device) {
        Scene scene = Scene.builder().property(property).name(name).active(true).createdBy(owner.getId()).build();
        scene.replaceActions(List.of(SceneAction.builder().controllableDevice(device)
                .capabilityCode(CapabilityCode.TURN_ON).parametersJson("{}").executionOrder(1).enabled(true).build()));
        return sceneRepository.save(scene);
    }

    private Recommendation saveRecommendation(String key, Property property, ControllableDevice device,
                                               Room room, String localTime, RecommendationStatus status,
                                               Instant expiresAt) {
        return recommendationRepository.save(Recommendation.builder().property(property)
                .recommendationKey("e2e-r144-" + key.toLowerCase(Locale.ROOT))
                .recommendationType(RecommendationType.SCHEDULE_OPPORTUNITY).sourceType("TEST_ONLY")
                .sourceModelFamily("TEST_ONLY").sourceModelVersion("TEST_ONLY")
                .sourceFeatureVersion("TEST_ONLY").sourceDecisionPolicyVersion("TEST_ONLY")
                .deviceId(device.getId()).roomId(room.getId()).capability("TURN_ON")
                .normalizedAction("ON").normalizedValue("ON").suggestedLocalTime(localTime)
                .titleKey("recommendation.schedule_opportunity")
                .structuredExplanation("{\"observed_on_n_days\":5,\"usually_around_local_time\":\"" + localTime + "\",\"time_dispersion_minutes\":8}")
                .status(status).generatedAt(Instant.now().minusSeconds(60)).expiresAt(expiresAt).build());
    }

    @Transactional(readOnly = true)
    public FixtureDescriptor descriptor() {
        return new FixtureDescriptor(owner.getId(), owner.getEmail(), propertyA.getId(), propertyB.getId(),
                roomA.getId(), deviceA.getId(), sceneA.getId(), presented.getId(), accepted.getId(), dismissed.getId(),
                ignored.getId(), expired.getId(), existingSchedule.getId(), sse.getId(), propertyBRecommendation.getId(), TIMEZONE,
                secondLightA.getId(), officeLightA.getId(), curtainA.getId(), airConditionerA.getId(),
                uniqueBedroomRoomA.getId(), uniqueBedroomLightA.getId(), restrictedLightA.getId(),
                doorLockA.getId(), foreignLightB.getId());
    }

    public AuthenticatedPrincipal ownerPrincipal() {
        return AuthenticatedPrincipal.builder().userId(owner.getId()).email(owner.getEmail())
                .firstName(owner.getFirstName()).lastName(owner.getLastName()).platformRole(Role.OWNER)
                .tenantIds(List.of(TENANT_ID)).tenantRoles(Map.of(TENANT_ID, TenantRole.MEMBER.name())).build();
    }

    public Long trustedDeviceId() {
        return trustedDeviceRepository.findByUserId(owner.getId()).stream().findFirst()
                .map(TrustedDevice::getId).orElseThrow();
    }

    @Transactional(readOnly = true)
    public RecommendationResponse responseFor(Long recommendationId) {
        Recommendation recommendation = recommendationRepository.findById(recommendationId).orElseThrow();
        return new RecommendationResponse(recommendation.getId(), recommendation.getRecommendationType(),
                recommendation.getTitleKey(), recommendation.getDeviceId(), recommendation.getRoomId(),
                recommendation.getCapability(), recommendation.getNormalizedAction(), recommendation.getNormalizedValue(),
                recommendation.getSuggestedLocalTime(), Map.of("observed_on_n_days", 5), recommendation.getStatus(),
                recommendation.getGeneratedAt(), recommendation.getExpiresAt(), recommendation.getAcceptedAt(),
                recommendation.getDismissedAt(), recommendation.getScheduleId());
    }

    public void emitRecommendationEvent(Long propertyId, Long recommendationId) {
        sseEmitterService.emitSceneEvent(propertyId, "RECOMMENDATION_CREATED", responseFor(recommendationId));
    }

    @Transactional(readOnly = true)
    public AssistantResourceCounts assistantResourceCounts() {
        long schedules = scheduleRepository.findAll().stream()
                .filter(item -> item.getName() != null && (item.getName().startsWith("Assistant schedule") || item.getName().startsWith("E2E R15.11")))
                .count();
        long scenes = sceneRepository.findAll().stream()
                .filter(item -> item.getName() != null && (item.getName().startsWith("Assistant") || item.getName().startsWith("Bedtime") || item.getName().startsWith("E2E R15.11")))
                .count();
        return new AssistantResourceCounts(schedules, scenes);
    }

    private void resetFixtureRows() {
        List<Property> properties = propertyRepository.findByTenantId(TENANT_ID);
        List<Long> propertyIds = properties.stream().map(Property::getId).toList();
        List<Recommendation> recommendations = recommendationRepository.findAll().stream()
                .filter(item -> item.getRecommendationKey() != null && item.getRecommendationKey().startsWith("e2e-r144-"))
                .toList();
        // Feedback is an append-only audit fact (R11).  A reset may remove the
        // replaceable fixture recommendation rows, but it must never delete or
        // rewrite their historical feedback events.
        if (!recommendations.isEmpty()) recommendationRepository.deleteAll(recommendations);
        scheduleRepository.deleteAll(scheduleRepository.findAll().stream()
                .filter(item -> item.getName() != null && item.getName().startsWith(PREFIX)).toList());
        sceneRepository.deleteAll(sceneRepository.findAll().stream()
                .filter(item -> item.getName() != null && item.getName().startsWith(PREFIX)).toList());
        if (!propertyIds.isEmpty()) {
            userDevicePermissionRepository.deleteAll(userDevicePermissionRepository.findAll().stream()
                    .filter(item -> item.getControllableDevice() != null
                            && propertyIds.contains(item.getControllableDevice().getPropertyId())).toList());
            deviceRepository.deleteAll(deviceRepository.findByPropertyIdIn(propertyIds));
            roomRepository.deleteAll(roomRepository.findByPropertyIdIn(propertyIds));
            propertyMembershipRepository.deleteAll(propertyMembershipRepository.findAll().stream()
                    .filter(item -> propertyIds.contains(parsePropertyId(item.getPropertyId()))).toList());
            propertyRepository.deleteAll(properties);
        }
        userRepository.findByEmail(OWNER_EMAIL).ifPresent(existing -> {
            entitlementRepository.deleteAll(entitlementRepository.findByUserId(existing.getId()).stream().toList());
            trustedDeviceRepository.deleteAll(trustedDeviceRepository.findByUserId(existing.getId()));
            tenantMembershipRepository.deleteAll(tenantMembershipRepository.findByUserId(existing.getId()));
            userRepository.delete(existing);
        });
        tenantRepository.findById(TENANT_ID).ifPresent(tenantRepository::delete);
    }

    private Long parsePropertyId(String value) {
        try {
            return value == null ? null : Long.valueOf(value);
        } catch (NumberFormatException ignored) {
            return null;
        }
    }

    public record FixtureDescriptor(Long ownerId, String ownerEmail, Long propertyAId, Long propertyBId,
                                    Long roomAId, Long deviceAId, Long sceneAId, Long presentedId, Long acceptedId,
                                    Long dismissedId, Long ignoredId, Long expiredId, Long existingScheduleId,
                                    Long sseId, Long propertyBRecommendationId, String timezone,
                                    Long secondLightAId, Long officeLightAId, Long curtainAId, Long airConditionerAId,
                                    Long uniqueBedroomRoomAId, Long uniqueBedroomLightAId, Long restrictedLightAId,
                                    Long doorLockAId, Long foreignLightBId) { }

    public record AssistantResourceCounts(long schedules, long scenes) { }
}
