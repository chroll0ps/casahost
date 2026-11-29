package com.casahost.backend.permissions.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.dto.OwnerDeviceResponse;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.DeviceCapabilityRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.execution.entity.ControllerAvailability;
import com.casahost.backend.execution.entity.DeviceControllerBinding;
import com.casahost.backend.execution.entity.ControllerOperationalState;
import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.execution.repository.ControllerOperationalStateRepository;
import com.casahost.backend.execution.repository.DeviceControllerBindingRepository;
import com.casahost.backend.permissions.dto.PermissionSimulationRequest;
import com.casahost.backend.permissions.dto.PermissionSimulationResponse;
import com.casahost.backend.permissions.dto.PermissionSimulationResponse.DiagnosticTraceStep;
import com.casahost.backend.permissions.entity.PermissionEffect;
import com.casahost.backend.permissions.entity.PermissionStatus;
import com.casahost.backend.permissions.entity.UserDeviceCommandPermission;
import com.casahost.backend.permissions.entity.UserDevicePermission;
import com.casahost.backend.permissions.repository.UserDevicePermissionRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.rooms.entity.Room;
import com.casahost.backend.rooms.repository.RoomRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class DeviceAuthorizationService {

    private final UserRepository userRepository;
    private final PropertyRepository propertyRepository;
    private final PropertyMembershipRepository propertyMembershipRepository;
    private final TenantMembershipRepository tenantMembershipRepository;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final DeviceCapabilityRepository deviceCapabilityRepository;
    private final UserDevicePermissionRepository userDevicePermissionRepository;
    private final RoomRepository roomRepository;
    private final ControllerOperationalStateRepository controllerOperationalStateRepository;
    private final DeviceControllerBindingRepository deviceControllerBindingRepository;
    private final ControllerNodeRepository controllerNodeRepository;
    private final com.casahost.backend.execution.repository.DeviceOperationalStateRepository deviceOperationalStateRepository;

    private static final Set<String> ACTIONABLE_COMMANDS = Set.of(
            "TURN_ON", "TURN_OFF", "SET_BRIGHTNESS", "SET_TEMPERATURE",
            "SET_MODE", "SET_FAN_SPEED", "OPEN", "CLOSE", "SET_POSITION",
            "LOCK", "UNLOCK"
    );

    private static final Set<String> ADMINISTRATIVE_COMMANDS = Set.of(
            "UPDATE_FIRMWARE", "CONFIGURE_DEVICE", "PAIR_DEVICE",
            "RESTART_GATEWAY", "FACTORY_RESET", "MQTT_CONFIGURATION"
    );

    public boolean isActionableCommand(String code) {
        return ACTIONABLE_COMMANDS.contains(code);
    }

    public boolean isAdministrativeCommand(String code) {
        return ADMINISTRATIVE_COMMANDS.contains(code);
    }

    /**
     * Batch-resolves all authorized devices for the authenticated owner across all accessible properties.
     * ZERO per-device N+1 database queries.
     */
    public List<OwnerDeviceResponse> resolveOwnerDevicesBatch(Long userId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND));

        // Pass 1: Find active property memberships for user
        List<PropertyMembership> memberships = propertyMembershipRepository.findByUserIdAndStatus(userId, MembershipStatus.ACTIVE);
        if (memberships.isEmpty()) {
            return Collections.emptyList();
        }

        List<Long> propertyIds = memberships.stream()
                .map(m -> Long.valueOf(m.getPropertyId()))
                .distinct()
                .collect(Collectors.toList());

        Map<Long, PropertyRole> propertyRoleMap = memberships.stream()
                .collect(Collectors.toMap(m -> Long.valueOf(m.getPropertyId()), PropertyMembership::getRole, (r1, r2) -> r1));

        Map<Long, Property> propertyMap = propertyRepository.findAllById(propertyIds).stream()
                .collect(Collectors.toMap(Property::getId, Function.identity()));

        // Pass 2: Batch fetch active controllable devices for accessible properties
        List<ControllableDevice> devices = controllableDeviceRepository.findByPropertyIdIn(propertyIds).stream()
                .filter(d -> d.getConfigurationStatus() == com.casahost.backend.devices.entity.ConfigurationStatus.ACTIVE)
                .collect(Collectors.toList());

        if (devices.isEmpty()) {
            return Collections.emptyList();
        }

        List<Long> deviceIds = devices.stream().map(ControllableDevice::getId).collect(Collectors.toList());

        List<Long> roomIds = devices.stream().map(ControllableDevice::getRoomId).filter(Objects::nonNull).distinct().collect(Collectors.toList());
        Map<Long, Room> roomMap = roomIds.isEmpty() ? Collections.emptyMap() : roomRepository.findAllById(roomIds).stream()
                .collect(Collectors.toMap(Room::getId, Function.identity()));

        // Pass 3: Batch fetch capabilities and explicit permissions
        List<DeviceCapability> capabilities = deviceCapabilityRepository.findAllByControllableDeviceIdIn(deviceIds);
        Map<Long, List<DeviceCapability>> deviceCapabilityMap = capabilities.stream()
                .collect(Collectors.groupingBy(c -> c.getControllableDevice().getId()));

        List<Long> controllerNodeIds = devices.stream().map(ControllableDevice::getControllerNodeId)
                .filter(Objects::nonNull).distinct().toList();
        Map<Long, ControllerOperationalState> controllerStateMap = controllerNodeIds.isEmpty()
                ? Collections.emptyMap()
                : controllerOperationalStateRepository.findByControllerNodeIdIn(controllerNodeIds).stream()
                .collect(Collectors.toMap(ControllerOperationalState::getControllerNodeId, Function.identity(), (left, right) -> left));

        List<UserDevicePermission> userPermissions = userDevicePermissionRepository.findAllByUserIdAndDeviceIdsWithCommands(userId, deviceIds);
        Map<Long, UserDevicePermission> devicePermissionMap = userPermissions.stream()
                .collect(Collectors.toMap(p -> p.getControllableDevice().getId(), p -> p, (p1, p2) -> p1));

        Map<Long, com.casahost.backend.execution.entity.DeviceOperationalState> deviceOpStateMap =
                deviceOperationalStateRepository.findByControllableDeviceIdIn(deviceIds).stream()
                        .collect(Collectors.toMap(
                                com.casahost.backend.execution.entity.DeviceOperationalState::getControllableDeviceId,
                                Function.identity(),
                                (d1, d2) -> d1
                        ));

        // Tenant membership is independent of the device being resolved.  Load
        // it once before the in-memory authorization pass rather than issuing
        // the same query once per device.  This path is used by every Owner
        // command, so the old per-device lookup added avoidable latency and
        // database contention when a property contains several devices.
        Set<String> activeTenantIds = tenantMembershipRepository
                .findByUserIdAndStatus(userId, MembershipStatus.ACTIVE).stream()
                .map(TenantMembership::getTenantId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());

        // Pass 4: In-memory hierarchical authorization resolution
        List<OwnerDeviceResponse> result = new ArrayList<>();
        Instant now = Instant.now();

        for (ControllableDevice device : devices) {
            Property property = propertyMap.get(device.getPropertyId());
            if (property == null) continue;

            PropertyRole role = propertyRoleMap.get(property.getId());
            if (role == null || (role != PropertyRole.OWNER_PRIMARY && role != PropertyRole.OWNER_FAMILY)) {
                continue; // Ineligible role
            }

            // Verify tenant membership & property active status
            if (property.getStatus() != PropertyStatus.ACTIVE) {
                continue;
            }

            boolean activeTenant = activeTenantIds.contains(property.getTenantId());
            if (!activeTenant) {
                continue;
            }

            // Device is visible
            boolean canView = true;

            List<DeviceCapability> devCaps = deviceCapabilityMap.getOrDefault(device.getId(), Collections.emptyList());
            List<String> techCaps = devCaps.stream().map(c -> c.getCapabilityCode().name()).collect(Collectors.toList());
            List<String> actionableCaps = techCaps.stream().filter(ACTIONABLE_COMMANDS::contains).collect(Collectors.toList());

            UserDevicePermission perm = devicePermissionMap.get(device.getId());

            boolean canControl = false;
            List<String> allowedCommands = new ArrayList<>();

            if (actionableCaps.isEmpty()) {
                // Read-only device or sensor: canControl = false, allowedCommands = []
                canControl = false;
            } else {
                // Check device-level control policy
                PermissionEffect ctrlEffect = getEffectiveEffect(perm, "CONTROL", now);

                if (ctrlEffect == PermissionEffect.DENY) {
                    canControl = false;
                } else {
                    // Evaluate actionable commands
                    for (String capCode : actionableCaps) {
                        if (evaluateSingleCommand(capCode, role, perm, now) == PermissionEffect.ALLOW) {
                            allowedCommands.add(capCode);
                        }
                    }

                    canControl = !allowedCommands.isEmpty() && ctrlEffect != PermissionEffect.DENY;
                }
            }

            Room room = device.getRoomId() != null ? roomMap.get(device.getRoomId()) : null;
            ControllerOperationalState controllerState = device.getControllerNodeId() == null
                    ? null : controllerStateMap.get(device.getControllerNodeId());
            String operationalState = controllerState == null || controllerState.getAvailabilityStatus() == null
                    ? ControllerAvailability.OFFLINE.name() : controllerState.getAvailabilityStatus().name();

            com.casahost.backend.execution.entity.DeviceOperationalState opState = deviceOpStateMap.get(device.getId());
            String statePayload = opState != null ? opState.getStatePayload() : null;
            String latestTelemetry = opState != null ? opState.getLatestTelemetry() : null;

            Instant devUpdatedAt = null;
            if (opState != null && opState.getUpdatedAt() != null) {
                devUpdatedAt = opState.getUpdatedAt();
            } else if (device.getUpdatedAt() != null) {
                devUpdatedAt = device.getUpdatedAt().atZone(java.time.ZoneId.systemDefault()).toInstant();
            }

            result.add(OwnerDeviceResponse.builder()
                    .id(device.getId())
                    .deviceKey(device.getDeviceKey())
                    .displayName(device.getDisplayName())
                    .deviceType(device.getDeviceType())
                    .propertyId(property.getId())
                    .propertyName(property.getName())
                    .roomId(room != null ? room.getId() : null)
                    .roomName(room != null ? room.getName() : null)
                    .configurationStatus(device.getConfigurationStatus())
                    .operationalState(operationalState)
                    .technicalCapabilities(techCaps)
                    .canView(canView)
                    .canControl(canControl)
                    .allowedCommands(allowedCommands)
                    .statePayload(statePayload)
                    .latestTelemetry(latestTelemetry)
                    .updatedAt(devUpdatedAt)
                    .build());
        }

        return result;
    }

    /**
     * Resolves single owner device response with safe 404 behavior if non-viewable.
     */
    public OwnerDeviceResponse resolveOwnerDeviceDetail(Long userId, Long deviceId) {
        List<OwnerDeviceResponse> all = resolveOwnerDevicesBatch(userId);
        return all.stream()
                .filter(d -> d.getId().equals(deviceId))
                .findFirst()
                .orElseThrow(() -> new CustomException("Device not found", HttpStatus.NOT_FOUND));
    }

    /**
     * Source-scoped authorization used immediately before an Owner command.
     * It avoids loading every device, room, capability and operational state
     * in the property just to answer one control decision.  The full detail
     * method remains the authority for GET detail/list responses.
     */
    public OwnerDeviceResponse resolveOwnerDeviceCommandDetail(Long userId, Long deviceId, String requestedCommand) {
        // Keep this command-only resolver on the same single-row native path
        // used by DeviceExecutionService.  Scene preflight invokes it once
        // per action; the former implementation repeated six remote queries
        // for every action in a multi-device Scene.
        return resolveOwnerCommandContext(userId, deviceId, requestedCommand).authorization();
    }

    /**
     * Resolves authorization and the immutable command target in one
     * read-only transaction.  DeviceExecutionService can therefore avoid
     * reopening the same device/controller/binding queries on separate
     * pooled connections immediately after authorization.
     */
    public OwnerCommandContext resolveOwnerCommandContext(Long userId, Long deviceId, String requestedCommand) {
        List<Object[]> rows = controllableDeviceRepository.findOwnerCommandTarget(userId, deviceId,
                requestedCommand == null ? "" : requestedCommand);
        if (rows.isEmpty()) {
            throw new CustomException("Device not found", HttpStatus.NOT_FOUND);
        }
        Object[] row = rows.get(0);

        Long targetId = numberAsLong(row[0]);
        Long propertyId = numberAsLong(row[5]);
        Long controllerNodeId = numberAsLong(row[6]);
        ControllableDevice device = ControllableDevice.builder()
                .id(targetId)
                .deviceKey((String) row[1])
                .displayName((String) row[2])
                .deviceType(com.casahost.backend.devices.entity.DeviceType.valueOf((String) row[3]))
                .configurationStatus(com.casahost.backend.devices.entity.ConfigurationStatus.valueOf((String) row[4]))
                .propertyId(propertyId)
                .controllerNodeId(controllerNodeId)
                .build();

        Boolean allowed = row[15] instanceof Boolean value ? value : Boolean.FALSE;
        OwnerDeviceResponse authorization = OwnerDeviceResponse.builder()
                .id(targetId)
                .deviceKey(device.getDeviceKey())
                .displayName(device.getDisplayName())
                .deviceType(device.getDeviceType())
                .propertyId(propertyId)
                .configurationStatus(device.getConfigurationStatus())
                .canView(true)
                .canControl(allowed)
                .allowedCommands(Boolean.TRUE.equals(allowed) && requestedCommand != null
                        ? List.of(requestedCommand) : Collections.emptyList())
                .updatedAt(device.getUpdatedAt() != null ? device.getUpdatedAt().atZone(java.time.ZoneId.systemDefault()).toInstant() : null)
                .build();

        ControllerNode controllerNode = null;
        if (numberAsLong(row[7]) != null) {
            controllerNode = ControllerNode.builder()
                    .id(numberAsLong(row[7]))
                    .controllerKey((String) row[8])
                    .status(com.casahost.backend.devices.entity.ControllerStatus.valueOf((String) row[9]))
                    .configurationVersion(numberAsLong(row[10]))
                    .physicalSource(row[16] == null
                            ? com.casahost.backend.ml.data.PhysicalSource.UNKNOWN
                            : com.casahost.backend.ml.data.PhysicalSource.valueOf((String) row[16]))
                    .build();
        }
        if (controllerNodeId == null || controllerNode == null) {
            throw new IllegalStateException("CONTROLLER_NOT_ASSIGNED");
        }

        DeviceControllerBinding binding = null;
        if (numberAsLong(row[11]) != null) {
            binding = DeviceControllerBinding.builder().id(numberAsLong(row[11]))
                    .controllableDeviceId(targetId).build();
        }
        if (binding == null) {
            throw new IllegalStateException("DEVICE_BINDING_MISSING");
        }

        ControllerOperationalState controllerState = null;
        if (row[12] != null) {
            controllerState = ControllerOperationalState.builder()
                    .controllerNodeId(controllerNode.getId())
                    .availabilityStatus(ControllerAvailability.valueOf((String) row[12]))
                    .appliedConfigurationVersion(numberAsLong(row[13]))
                    .lastSeenAt(asInstant(row[14]))
                    .build();
        }
        return new OwnerCommandContext(authorization, device, controllerNode, binding, controllerState);
    }

    private static Long numberAsLong(Object value) {
        return value instanceof Number number ? number.longValue() : null;
    }

    private static Instant asInstant(Object value) {
        if (value instanceof java.sql.Timestamp timestamp) return timestamp.toInstant();
        if (value instanceof java.time.OffsetDateTime offsetDateTime) return offsetDateTime.toInstant();
        if (value instanceof java.time.LocalDateTime localDateTime) return localDateTime.toInstant(java.time.ZoneOffset.UTC);
        if (value instanceof Instant instant) return instant;
        return null;
    }

    public record OwnerCommandContext(OwnerDeviceResponse authorization,
                                      ControllableDevice device,
                                      ControllerNode controllerNode,
                                      DeviceControllerBinding binding,
                                      ControllerOperationalState controllerState) {
    }

    /**
     * Resolves owner devices for a specific property.
     */
    public List<OwnerDeviceResponse> resolveOwnerPropertyDevices(Long userId, Long propertyId) {
        return resolveOwnerDevicesBatch(userId).stream()
                .filter(d -> d.getPropertyId().equals(propertyId))
                .collect(Collectors.toList());
    }

    /**
     * Resolves owner devices for a specific room.
     */
    public List<OwnerDeviceResponse> resolveOwnerRoomDevices(Long userId, Long roomId) {
        return resolveOwnerDevicesBatch(userId).stream()
                .filter(d -> d.getRoomId() != null && d.getRoomId().equals(roomId))
                .collect(Collectors.toList());
    }

    /**
     * Performs a detailed diagnostic permission simulation for Admin diagnostics.
     */
    public PermissionSimulationResponse simulatePermission(PermissionSimulationRequest request) {
        User user = userRepository.findById(request.getUserId())
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND));

        ControllableDevice device = controllableDeviceRepository.findById(request.getControllableDeviceId())
                .orElseThrow(() -> new CustomException("ControllableDevice not found", HttpStatus.NOT_FOUND));

        Property property = propertyRepository.findById(device.getPropertyId())
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND));

        List<DiagnosticTraceStep> trace = new ArrayList<>();

        // 1. Tenant Isolation
        List<TenantMembership> tenantMemberships = tenantMembershipRepository.findByUserIdAndStatus(user.getId(), MembershipStatus.ACTIVE);
        boolean activeTenant = tenantMemberships.stream().anyMatch(tm -> tm.getTenantId().equals(property.getTenantId()));
        if (!activeTenant) {
            trace.add(DiagnosticTraceStep.builder()
                    .stepName("Tenant Isolation")
                    .passed(false)
                    .description("User has no active membership in tenant " + property.getTenantId())
                    .code("CROSS_TENANT")
                    .build());

            return PermissionSimulationResponse.builder()
                    .decision("DENY")
                    .source("PROPERTY_MEMBERSHIP")
                    .reasonCode("CROSS_TENANT")
                    .reason("Cross-tenant access denied")
                    .canView(false)
                    .canControl(false)
                    .allowedCommands(Collections.emptyList())
                    .diagnosticTrace(trace)
                    .build();
        }
        trace.add(DiagnosticTraceStep.builder()
                .stepName("Tenant Isolation")
                .passed(true)
                .description("Tenant membership confirmed")
                .code("PASSED")
                .build());

        // 2. Property Membership
        Optional<PropertyMembership> membershipOpt = propertyMembershipRepository.findByUserIdAndPropertyId(user.getId(), String.valueOf(property.getId()));
        if (membershipOpt.isEmpty() || membershipOpt.get().getStatus() != MembershipStatus.ACTIVE) {
            trace.add(DiagnosticTraceStep.builder()
                    .stepName("Property Membership")
                    .passed(false)
                    .description("User is not an active member of this property")
                    .code("NO_PROPERTY_MEMBERSHIP")
                    .build());

            return PermissionSimulationResponse.builder()
                    .decision("DENY")
                    .source("PROPERTY_MEMBERSHIP")
                    .reasonCode("NO_PROPERTY_MEMBERSHIP")
                    .reason("No active property membership")
                    .canView(false)
                    .canControl(false)
                    .allowedCommands(Collections.emptyList())
                    .diagnosticTrace(trace)
                    .build();
        }

        PropertyRole role = membershipOpt.get().getRole();
        if (role != PropertyRole.OWNER_PRIMARY && role != PropertyRole.OWNER_FAMILY) {
            trace.add(DiagnosticTraceStep.builder()
                    .stepName("Role Eligibility")
                    .passed(false)
                    .description("Property role " + role + " is not eligible for Owner Device access")
                    .code("NO_PROPERTY_MEMBERSHIP")
                    .build());

            return PermissionSimulationResponse.builder()
                    .decision("DENY")
                    .source("PROPERTY_MEMBERSHIP")
                    .reasonCode("NO_PROPERTY_MEMBERSHIP")
                    .reason("Ineligible property role")
                    .canView(false)
                    .canControl(false)
                    .allowedCommands(Collections.emptyList())
                    .diagnosticTrace(trace)
                    .build();
        }
        trace.add(DiagnosticTraceStep.builder()
                .stepName("Property Membership")
                .passed(true)
                .description("Active property membership confirmed with role " + role)
                .code("PASSED")
                .build());

        // 3. Device Status
        if (device.getConfigurationStatus() != com.casahost.backend.devices.entity.ConfigurationStatus.ACTIVE) {
            trace.add(DiagnosticTraceStep.builder()
                    .stepName("Device Configuration Status")
                    .passed(false)
                    .description("Device configuration status is INACTIVE")
                    .code("DEVICE_HIDDEN")
                    .build());

            return PermissionSimulationResponse.builder()
                    .decision("DENY")
                    .source("DEVICE_POLICY")
                    .reasonCode("DEVICE_HIDDEN")
                    .reason("Device is inactive")
                    .canView(false)
                    .canControl(false)
                    .allowedCommands(Collections.emptyList())
                    .diagnosticTrace(trace)
                    .build();
        }

        // Check single command request if specified
        String requestedCap = request.getCapabilityCode();
        if (requestedCap != null && !requestedCap.isBlank()) {
            if (ADMINISTRATIVE_COMMANDS.contains(requestedCap)) {
                trace.add(DiagnosticTraceStep.builder()
                        .stepName("Administrative Command Check")
                        .passed(false)
                        .description("Administrative operation " + requestedCap + " is restricted for owners")
                        .code("ADMINISTRATIVE_RESTRICTION")
                        .build());

                return PermissionSimulationResponse.builder()
                        .decision("DENY")
                        .source("SYSTEM_SAFETY")
                        .reasonCode("ADMINISTRATIVE_RESTRICTION")
                        .reason("Administrative command restricted")
                        .canView(true)
                        .canControl(false)
                        .allowedCommands(Collections.emptyList())
                        .diagnosticTrace(trace)
                        .build();
            }

            try {
                CapabilityCode enumCode = CapabilityCode.valueOf(requestedCap);
                boolean supported = deviceCapabilityRepository.findByControllableDeviceIdAndCapabilityCode(device.getId(), enumCode).isPresent();
                if (!supported) {
                    trace.add(DiagnosticTraceStep.builder()
                            .stepName("Device Capability Support")
                            .passed(false)
                            .description("Device model does not support capability " + requestedCap)
                            .code("UNSUPPORTED_CAPABILITY")
                            .build());

                    return PermissionSimulationResponse.builder()
                            .decision("DENY")
                            .source("DEVICE_CAPABILITY")
                            .reasonCode("UNSUPPORTED_CAPABILITY")
                            .reason("Capability unsupported by device model")
                            .canView(true)
                            .canControl(false)
                            .allowedCommands(Collections.emptyList())
                            .diagnosticTrace(trace)
                            .build();
                }
            } catch (IllegalArgumentException e) {
                return PermissionSimulationResponse.builder()
                        .decision("DENY")
                        .source("DEVICE_CAPABILITY")
                        .reasonCode("UNSUPPORTED_CAPABILITY")
                        .reason("Invalid capability code")
                        .canView(true)
                        .canControl(false)
                        .allowedCommands(Collections.emptyList())
                        .diagnosticTrace(trace)
                        .build();
            }
        }

        // Full batch resolution
        OwnerDeviceResponse detail = resolveOwnerDeviceDetail(user.getId(), device.getId());

        PermissionEffect finalDecision = (detail.getCanControl() && (requestedCap == null || detail.getAllowedCommands().contains(requestedCap)))
                ? PermissionEffect.ALLOW : PermissionEffect.DENY;

        String reasonCode = finalDecision == PermissionEffect.ALLOW ? "VALID_AUTHORIZATION" : "EXPLICIT_DENY";
        String source = requestedCap != null ? "USER_DEVICE_PERMISSION" : "ROLE_BASELINE";

        return PermissionSimulationResponse.builder()
                .decision(finalDecision.name())
                .source(source)
                .reasonCode(reasonCode)
                .reason("Authorization evaluation completed successfully")
                .canView(detail.getCanView())
                .canControl(detail.getCanControl())
                .allowedCommands(detail.getAllowedCommands())
                .diagnosticTrace(trace)
                .build();
    }

    private PermissionEffect getEffectiveEffect(UserDevicePermission perm, String target, Instant now) {
        if (perm == null || perm.getStatus() != PermissionStatus.ACTIVE) {
            return PermissionEffect.INHERIT;
        }

        // Evaluate validity window
        if (perm.getValidFrom() != null && now.isBefore(perm.getValidFrom())) {
            return PermissionEffect.INHERIT; // Inapplicable outside window
        }
        if (perm.getValidUntil() != null && now.isAfter(perm.getValidUntil())) {
            return PermissionEffect.INHERIT; // Expired outside window
        }

        if ("VIEW".equals(target)) {
            return perm.getViewEffect();
        } else if ("CONTROL".equals(target)) {
            return perm.getControlEffect();
        }
        return PermissionEffect.INHERIT;
    }

    private PermissionEffect evaluateSingleCommand(String capCode, PropertyRole role, UserDevicePermission perm, Instant now) {
        if (ADMINISTRATIVE_COMMANDS.contains(capCode)) {
            return PermissionEffect.DENY;
        }

        if (!ACTIONABLE_COMMANDS.contains(capCode)) {
            return PermissionEffect.DENY;
        }

        // 1. Explicit command override
        if (perm != null && perm.getStatus() == PermissionStatus.ACTIVE) {
            boolean validTime = (perm.getValidFrom() == null || !now.isBefore(perm.getValidFrom())) &&
                                (perm.getValidUntil() == null || !now.isAfter(perm.getValidUntil()));

            if (validTime) {
                Optional<UserDeviceCommandPermission> cmdPermOpt = perm.getCommandPermissions().stream()
                        .filter(cp -> cp.getCapabilityCode().equals(capCode))
                        .findFirst();

                if (cmdPermOpt.isPresent()) {
                    PermissionEffect effect = cmdPermOpt.get().getEffect();
                    if (effect != PermissionEffect.INHERIT) {
                        return effect;
                    }
                }
            }
        }

        // 2. Role baseline fallback
        if (role == PropertyRole.OWNER_PRIMARY) {
            return PermissionEffect.ALLOW;
        } else if (role == PropertyRole.OWNER_FAMILY) {
            if ("UNLOCK".equals(capCode)) {
                return PermissionEffect.DENY; // OWNER_FAMILY UNLOCK requires explicit ALLOW
            }
            return PermissionEffect.ALLOW;
        }

        return PermissionEffect.DENY;
    }
}
