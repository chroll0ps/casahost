package com.casahost.backend.permissions.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.DeviceCapabilityRepository;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.permissions.dto.AdminUserDeviceCommandPermissionRequest;
import com.casahost.backend.permissions.dto.AdminUserDeviceCommandPermissionResponse;
import com.casahost.backend.permissions.dto.AdminUserDevicePermissionRequest;
import com.casahost.backend.permissions.dto.AdminUserDevicePermissionResponse;
import com.casahost.backend.permissions.dto.AdminOwnerDevicePermissionBatchRequest;
import com.casahost.backend.permissions.dto.AdminOwnerDevicePermissionResponse;
import com.casahost.backend.permissions.entity.PermissionEffect;
import com.casahost.backend.permissions.entity.PermissionStatus;
import com.casahost.backend.permissions.entity.UserDeviceCommandPermission;
import com.casahost.backend.permissions.entity.UserDevicePermission;
import com.casahost.backend.permissions.repository.UserDeviceCommandPermissionRepository;
import com.casahost.backend.permissions.repository.UserDevicePermissionRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import com.casahost.backend.rooms.entity.Room;
import com.casahost.backend.rooms.repository.RoomRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Transactional
public class AdminUserDevicePermissionService {

    private final UserDevicePermissionRepository userDevicePermissionRepository;
    private final UserDeviceCommandPermissionRepository userDeviceCommandPermissionRepository;
    private final UserRepository userRepository;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final DeviceCapabilityRepository deviceCapabilityRepository;
    private final PropertyRepository propertyRepository;
    private final PropertyMembershipRepository propertyMembershipRepository;
    private final TenantMembershipRepository tenantMembershipRepository;
    private final SecurityAuditService securityAuditService;
    private final DeviceAuthorizationService deviceAuthorizationService;
    private final DeviceSseEmitterService deviceSseEmitterService;
    private final RoomRepository roomRepository;

    private static final String STORAGE_SEMANTICS = "GRANT_AND_DENY";

    /** Property-scoped read model used by the admin permissions matrix. */
    @Transactional(readOnly = true)
    public AdminOwnerDevicePermissionResponse getPropertyWorkspace(Long userId, Long propertyId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new CustomException("Owner not found", HttpStatus.NOT_FOUND, "OWNER_NOT_FOUND"));
        Property property = authorizedOwnerProperty(userId, propertyId);
        PropertyMembership membership = propertyMembershipRepository
                .findByUserIdAndPropertyIdAndStatus(userId, String.valueOf(propertyId), MembershipStatus.ACTIVE)
                .orElseThrow(() -> new CustomException("Owner lacks active property membership", HttpStatus.FORBIDDEN, "PROPERTY_MEMBERSHIP_REQUIRED"));

        List<PropertyMembership> memberships = propertyMembershipRepository.findByUserIdAndStatus(userId, MembershipStatus.ACTIVE);
        List<AdminOwnerDevicePermissionResponse.MembershipSummary> membershipSummaries = memberships.stream()
                .map(m -> propertyRepository.findById(parsePropertyId(m.getPropertyId())).map(p ->
                        AdminOwnerDevicePermissionResponse.MembershipSummary.builder()
                                .houseId(p.getId()).houseName(p.getName()).city(p.getCity())
                                .role(m.getRole().name()).active(true).build()).orElse(null))
                .filter(Objects::nonNull).collect(Collectors.toList());

        List<Room> rooms = roomRepository.findByPropertyId(propertyId);
        List<ControllableDevice> devices = controllableDeviceRepository.findByPropertyId(propertyId);
        List<Long> deviceIds = devices.stream().map(ControllableDevice::getId).toList();
        Map<Long, List<DeviceCapability>> capabilityMap = deviceIds.isEmpty() ? Collections.emptyMap() :
                deviceCapabilityRepository.findAllByControllableDeviceIdIn(deviceIds).stream()
                        .collect(Collectors.groupingBy(cap -> cap.getControllableDevice().getId()));
        Map<Long, UserDevicePermission> permissionMap = userDevicePermissionRepository.findByUserId(userId).stream()
                .filter(p -> p.getControllableDevice() != null && propertyId.equals(p.getControllableDevice().getPropertyId()))
                .collect(Collectors.toMap(p -> p.getControllableDevice().getId(), p -> p, (a, b) -> b));
        Map<Long, Room> roomMap = rooms.stream().collect(Collectors.toMap(Room::getId, r -> r));
        long revision = computeRevision(permissionMap.values());

        List<AdminOwnerDevicePermissionResponse.DeviceSummary> deviceSummaries = devices.stream().map(device -> {
            UserDevicePermission permission = permissionMap.get(device.getId());
            Room room = device.getRoomId() == null ? null : roomMap.get(device.getRoomId());
            Map<String, PermissionEffect> overrides = permission == null ? Collections.emptyMap() : permission.getCommandPermissions().stream()
                    .collect(Collectors.toMap(UserDeviceCommandPermission::getCapabilityCode, UserDeviceCommandPermission::getEffect, (a, b) -> b));
            List<AdminOwnerDevicePermissionResponse.CapabilitySummary> caps = capabilityMap.getOrDefault(device.getId(), Collections.emptyList()).stream().map(cap -> {
                String code = cap.getCapabilityCode().name();
                boolean locked = !deviceAuthorizationService.isActionableCommand(code) || deviceAuthorizationService.isAdministrativeCommand(code);
                PermissionEffect explicit = permission != null && permission.getStatus() == PermissionStatus.ACTIVE
                        ? overrides.getOrDefault(code, permission.getControlEffect()) : PermissionEffect.INHERIT;
                PermissionEffect effective = effectiveEffect(membership.getRole(), permission, code, overrides, locked);
                return AdminOwnerDevicePermissionResponse.CapabilitySummary.builder().id(cap.getId()).capabilityCode(code)
                        .immutable(true).systemLocked(locked).explicitEffect(explicit).effectiveEffect(effective).build();
            }).toList();
            return AdminOwnerDevicePermissionResponse.DeviceSummary.builder().id(device.getId()).displayName(device.getDisplayName())
                    .deviceType(device.getDeviceType()).deviceKey(device.getDeviceKey()).configurationStatus(device.getConfigurationStatus())
                    .propertyId(propertyId).roomId(device.getRoomId()).roomName(room == null ? null : room.getName()).capabilities(caps).build();
        }).toList();

        List<AdminOwnerDevicePermissionResponse.ExplicitPermission> explicitPermissions = permissionMap.values().stream().map(this::mapExplicitPermission).toList();
        String userName = (user.getFirstName() + " " + user.getLastName()).trim();
        return AdminOwnerDevicePermissionResponse.builder().revision(revision).storageSemantics(STORAGE_SEMANTICS)
                .user(AdminOwnerDevicePermissionResponse.OwnerSummary.builder().id(user.getId()).name(userName).email(user.getEmail()).build())
                .property(AdminOwnerDevicePermissionResponse.PropertySummary.builder().id(property.getId()).name(property.getName()).address(property.getAddress()).city(property.getCity()).status(property.getStatus().name()).tenantId(property.getTenantId()).build())
                .memberships(membershipSummaries)
                .rooms(rooms.stream().map(r -> AdminOwnerDevicePermissionResponse.RoomSummary.builder().id(r.getId()).propertyId(r.getPropertyId()).name(r.getName()).type(r.getType()).build()).toList())
                .devices(deviceSummaries).permissions(explicitPermissions).audits(Collections.emptyList()).planDefault("ALLOW").roleDefault("ALLOW").build();
    }

    /** Transactional property-scoped batch mutation; permission writes never publish MQTT. */
    public AdminOwnerDevicePermissionResponse savePropertyWorkspace(Long userId, Long propertyId, AdminOwnerDevicePermissionBatchRequest request, Long adminUserId, String correlationId) {
        authorizedOwnerProperty(userId, propertyId);
        AdminOwnerDevicePermissionResponse current = getPropertyWorkspace(userId, propertyId);
        if (!Objects.equals(current.getRevision(), request.getExpectedRevision())) {
            throw new CustomException("Policy revision is stale. Refresh and review the latest permissions.", HttpStatus.CONFLICT, "PERMISSION_REVISION_CONFLICT");
        }
        Set<Long> seenDevices = new HashSet<>();
        List<AdminOwnerDevicePermissionBatchRequest.DeviceMutation> mutations = Optional.ofNullable(request.getPermissions()).orElse(List.of());
        // Validate the complete batch before touching the persistence layer. This keeps a malformed
        // multi-device request from ever producing a partial authorization update, even if a caller
        // bypasses the renderer and submits an invalid capability in a later item.
        for (AdminOwnerDevicePermissionBatchRequest.DeviceMutation mutation : mutations) {
            if (!seenDevices.add(mutation.getDeviceId())) throw new CustomException("Duplicate device in permission batch", HttpStatus.BAD_REQUEST, "DUPLICATE_DEVICE");
            ControllableDevice device = controllableDeviceRepository.findById(mutation.getDeviceId())
                    .orElseThrow(() -> new CustomException("ControllableDevice not found", HttpStatus.NOT_FOUND, "DEVICE_NOT_FOUND"));
            if (!propertyId.equals(device.getPropertyId())) throw new CustomException("Device does not belong to requested property", HttpStatus.FORBIDDEN, "PROPERTY_SCOPE_VIOLATION");
            List<AdminOwnerDevicePermissionBatchRequest.CommandMutation> overrides = Optional.ofNullable(mutation.getCommandOverrides()).orElse(List.of());
            for (AdminOwnerDevicePermissionBatchRequest.CommandMutation command : overrides) {
                if (!isSupportedCapability(device, command.getCapabilityCode())) throw new CustomException("Capability is not supported by this device", HttpStatus.UNPROCESSABLE_ENTITY, "UNSUPPORTED_CAPABILITY");
                if (!deviceAuthorizationService.isActionableCommand(command.getCapabilityCode()) || deviceAuthorizationService.isAdministrativeCommand(command.getCapabilityCode())) {
                    throw new CustomException("This capability is protected and cannot be granted to owners", HttpStatus.UNPROCESSABLE_ENTITY, "CAPABILITY_PROTECTED");
                }
            }
        }
        for (AdminOwnerDevicePermissionBatchRequest.DeviceMutation mutation : mutations) {
            List<AdminOwnerDevicePermissionBatchRequest.CommandMutation> overrides = Optional.ofNullable(mutation.getCommandOverrides()).orElse(List.of());
            AdminUserDevicePermissionRequest single = AdminUserDevicePermissionRequest.builder().viewEffect(mutation.getViewEffect()).controlEffect(mutation.getControlEffect())
                    .commandOverrides(overrides.stream().map(c -> AdminUserDeviceCommandPermissionRequest.builder().capabilityCode(c.getCapabilityCode()).effect(c.getEffect()).build()).toList()).build();
            upsertUserDevicePermission(userId, mutation.getDeviceId(), single, adminUserId, correlationId);
        }
        return getPropertyWorkspace(userId, propertyId);
    }

    private Property authorizedOwnerProperty(Long userId, Long propertyId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));
        if (property.getStatus() != PropertyStatus.ACTIVE) throw new CustomException("Property is inactive", HttpStatus.UNPROCESSABLE_ENTITY, "PROPERTY_INACTIVE");
        boolean tenantAccess = tenantMembershipRepository.findByUserIdAndStatus(userId, MembershipStatus.ACTIVE).stream().anyMatch(m -> property.getTenantId().equals(m.getTenantId()));
        if (!tenantAccess) throw new CustomException("Cross-tenant property access denied", HttpStatus.FORBIDDEN, "CROSS_TENANT");
        PropertyMembership membership = propertyMembershipRepository.findByUserIdAndPropertyIdAndStatus(userId, String.valueOf(propertyId), MembershipStatus.ACTIVE)
                .orElseThrow(() -> new CustomException("Owner lacks active property membership", HttpStatus.FORBIDDEN, "PROPERTY_MEMBERSHIP_REQUIRED"));
        if (!membership.getRole().isEligibleForOwnerWeb()) throw new CustomException("Property role cannot manage owner device permissions", HttpStatus.FORBIDDEN, "PROPERTY_ROLE_FORBIDDEN");
        return property;
    }

    private static Long parsePropertyId(String value) { try { return Long.valueOf(value); } catch (NumberFormatException ex) { return -1L; } }
    /**
     * Build a stable optimistic-concurrency token from the policy users can see.
     *
     * The persistence model keeps historical command rows at INHERIT when an
     * override is removed. Hashing those implementation details made the
     * revision change after an otherwise equivalent save, so the next click
     * incorrectly reported a stale policy. Canonicalize only explicit effects,
     * with deterministic ordering, so equivalent policies always share a
     * revision regardless of JPA row order or retained INHERIT rows.
     */
    private static long computeRevision(Collection<UserDevicePermission> permissions) {
        if (permissions.isEmpty()) return 1L;
        String canonical = permissions.stream()
                .sorted(Comparator.comparing(p -> p.getControllableDevice().getId()))
                .map(p -> {
                    String commands = p.getCommandPermissions().stream()
                            .filter(c -> c.getEffect() != PermissionEffect.INHERIT)
                            .sorted(Comparator.comparing(UserDeviceCommandPermission::getCapabilityCode))
                            .map(c -> c.getCapabilityCode() + ":" + c.getEffect().name())
                            .collect(Collectors.joining(","));
                    return p.getControllableDevice().getId() + "|" + p.getStatus() + "|" + p.getViewEffect() + "|" + p.getControlEffect() + "|" + commands;
                })
                .collect(Collectors.joining(";"));
        long revision = Integer.toUnsignedLong(canonical.hashCode());
        return revision == 0L ? 1L : revision;
    }
    private PermissionEffect effectiveEffect(PropertyRole role, UserDevicePermission permission, String code, Map<String, PermissionEffect> overrides, boolean locked) {
        if (locked) return PermissionEffect.DENY;
        if (permission != null && permission.getStatus() == PermissionStatus.ACTIVE && permission.getControlEffect() == PermissionEffect.DENY) return PermissionEffect.DENY;
        PermissionEffect explicit = permission != null && permission.getStatus() == PermissionStatus.ACTIVE ? overrides.getOrDefault(code, PermissionEffect.INHERIT) : PermissionEffect.INHERIT;
        if (explicit != PermissionEffect.INHERIT) return explicit;
        return role == PropertyRole.OWNER_FAMILY && "UNLOCK".equals(code) ? PermissionEffect.DENY : PermissionEffect.ALLOW;
    }
    private boolean isSupportedCapability(ControllableDevice device, String code) {
        try { return deviceCapabilityRepository.findByControllableDeviceIdAndCapabilityCode(device.getId(), CapabilityCode.valueOf(code)).isPresent(); }
        catch (IllegalArgumentException ex) { return false; }
    }
    private AdminOwnerDevicePermissionResponse.ExplicitPermission mapExplicitPermission(UserDevicePermission permission) {
        return AdminOwnerDevicePermissionResponse.ExplicitPermission.builder().id(permission.getId()).userId(permission.getUser().getId()).controllableDeviceId(permission.getControllableDevice().getId()).viewEffect(permission.getViewEffect()).controlEffect(permission.getControlEffect()).status(permission.getStatus()).commandOverrides(permission.getCommandPermissions().stream().map(c -> AdminOwnerDevicePermissionResponse.CommandOverride.builder().id(c.getId()).capabilityCode(c.getCapabilityCode()).effect(c.getEffect()).build()).toList()).build();
    }

    public AdminUserDevicePermissionResponse getUserDevicePermission(Long userId, Long deviceId) {
        UserDevicePermission perm = userDevicePermissionRepository.findByUserIdAndControllableDeviceId(userId, deviceId)
                .orElseThrow(() -> new CustomException("UserDevicePermission not found", HttpStatus.NOT_FOUND));

        return mapToResponse(perm);
    }

    public List<AdminUserDevicePermissionResponse> getUserDevicePermissions(Long userId) {
        return userDevicePermissionRepository.findByUserId(userId).stream()
                .map(this::mapToResponse)
                .collect(Collectors.toList());
    }

    public AdminUserDevicePermissionResponse upsertUserDevicePermission(Long userId, Long deviceId, AdminUserDevicePermissionRequest request, Long adminUserId, String correlationId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND));

        ControllableDevice device = controllableDeviceRepository.findById(deviceId)
                .orElseThrow(() -> new CustomException("ControllableDevice not found", HttpStatus.NOT_FOUND));

        User adminUser = adminUserId != null ? userRepository.findById(adminUserId).orElse(null) : null;

        Property property = propertyRepository.findById(device.getPropertyId())
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND));

        // Save validation
        if (property.getStatus() != PropertyStatus.ACTIVE) {
            throw new CustomException("Property is inactive", HttpStatus.UNPROCESSABLE_ENTITY);
        }

        List<TenantMembership> tenantMemberships = tenantMembershipRepository.findByUserIdAndStatus(userId, MembershipStatus.ACTIVE);
        boolean activeTenant = tenantMemberships.stream().anyMatch(tm -> tm.getTenantId().equals(property.getTenantId()));
        if (!activeTenant) {
            throw new CustomException("User lacks active tenant membership", HttpStatus.FORBIDDEN);
        }

        PropertyMembership membership = propertyMembershipRepository.findByUserIdAndPropertyId(userId, String.valueOf(property.getId()))
                .orElseThrow(() -> new CustomException("User lacks active property membership", HttpStatus.FORBIDDEN));

        if (membership.getStatus() != MembershipStatus.ACTIVE) {
            throw new CustomException("User lacks active property membership", HttpStatus.FORBIDDEN);
        }

        if (!membership.getRole().isEligibleForOwnerWeb()) {
            throw new CustomException("Ineligible property role for device permission grant", HttpStatus.FORBIDDEN);
        }

        // Validate command overrides if provided
        List<DeviceCapability> devCaps = deviceCapabilityRepository.findByControllableDeviceId(device.getId());
        Set<String> supportedTechCaps = devCaps.stream().map(c -> c.getCapabilityCode().name()).collect(Collectors.toSet());

        if (request.getCommandOverrides() != null) {
            for (AdminUserDeviceCommandPermissionRequest cmdReq : request.getCommandOverrides()) {
                String code = cmdReq.getCapabilityCode();

                if (!supportedTechCaps.contains(code)) {
                    throw new CustomException("Capability " + code + " is not technically supported by this device model", HttpStatus.UNPROCESSABLE_ENTITY);
                }

                if (!deviceAuthorizationService.isActionableCommand(code)) {
                    throw new CustomException("Capability " + code + " is not an actionable control command", HttpStatus.UNPROCESSABLE_ENTITY);
                }

                if (deviceAuthorizationService.isAdministrativeCommand(code)) {
                    throw new CustomException("Capability " + code + " is an administrative command and cannot be granted to owners", HttpStatus.UNPROCESSABLE_ENTITY);
                }
            }
        }

        Optional<UserDevicePermission> existingOpt = userDevicePermissionRepository.findByUserIdAndControllableDeviceId(userId, deviceId);
        UserDevicePermission perm;
        boolean isNew = existingOpt.isEmpty();

        if (isNew) {
            perm = UserDevicePermission.builder()
                    .user(user)
                    .controllableDevice(device)
                    .viewEffect(request.getViewEffect())
                    .controlEffect(request.getControlEffect())
                    .status(PermissionStatus.ACTIVE)
                    .validFrom(request.getValidFrom())
                    .validUntil(request.getValidUntil())
                    .createdByAdmin(adminUser)
                    .build();
        } else {
            perm = existingOpt.get();
            perm.setViewEffect(request.getViewEffect());
            perm.setControlEffect(request.getControlEffect());
            perm.setStatus(PermissionStatus.ACTIVE);
            perm.setValidFrom(request.getValidFrom());
            perm.setValidUntil(request.getValidUntil());
            perm.setCreatedByAdmin(adminUser);
        }

        // Save parent first to establish ID if new
        perm = userDevicePermissionRepository.save(perm);

        // Update command overrides: reset previous overrides to INHERIT unless explicitly set
        Map<String, PermissionEffect> newCommandEffects = new HashMap<>();
        if (request.getCommandOverrides() != null) {
            for (AdminUserDeviceCommandPermissionRequest cmdReq : request.getCommandOverrides()) {
                newCommandEffects.put(cmdReq.getCapabilityCode(), cmdReq.getEffect());
            }
        }

        // Neutralize existing command overrides not present in new request
        for (UserDeviceCommandPermission existingCmd : perm.getCommandPermissions()) {
            if (!newCommandEffects.containsKey(existingCmd.getCapabilityCode())) {
                existingCmd.setEffect(PermissionEffect.INHERIT);
            } else {
                existingCmd.setEffect(newCommandEffects.get(existingCmd.getCapabilityCode()));
                newCommandEffects.remove(existingCmd.getCapabilityCode());
            }
        }

        // Add new command overrides
        for (Map.Entry<String, PermissionEffect> entry : newCommandEffects.entrySet()) {
            UserDeviceCommandPermission cmdPerm = UserDeviceCommandPermission.builder()
                    .userDevicePermission(perm)
                    .capabilityCode(entry.getKey())
                    .effect(entry.getValue())
                    .build();
            perm.getCommandPermissions().add(cmdPerm);
        }

        perm = userDevicePermissionRepository.save(perm);

        String eventType = isNew ? "USER_DEVICE_PERMISSION_CREATED" : "USER_DEVICE_PERMISSION_UPDATED";
        securityAuditService.recordEvent(eventType, user.getId(), user.getEmail(), property.getTenantId(), null, null, correlationId, "SUCCESS",
                "deviceId=" + device.getId() + ", viewEffect=" + request.getViewEffect() + ", controlEffect=" + request.getControlEffect());

        deviceSseEmitterService.invalidateUser(userId);

        return mapToResponse(perm);
    }

    public AdminUserDevicePermissionResponse revokeUserDevicePermission(Long userId, Long deviceId, String correlationId) {
        UserDevicePermission perm = userDevicePermissionRepository.findByUserIdAndControllableDeviceId(userId, deviceId)
                .orElseThrow(() -> new CustomException("UserDevicePermission not found", HttpStatus.NOT_FOUND));

        perm.setStatus(PermissionStatus.REVOKED);

        // Neutralize command overrides to INHERIT to prevent resurrection
        for (UserDeviceCommandPermission cmdPerm : perm.getCommandPermissions()) {
            cmdPerm.setEffect(PermissionEffect.INHERIT);
        }

        perm = userDevicePermissionRepository.save(perm);

        Property property = propertyRepository.findById(perm.getControllableDevice().getPropertyId()).orElse(null);
        String tenantId = property != null ? property.getTenantId() : null;

        securityAuditService.recordEvent("USER_DEVICE_PERMISSION_REVOKED", perm.getUser().getId(), perm.getUser().getEmail(),
                tenantId, null, null, correlationId, "SUCCESS", "deviceId=" + deviceId + ", status=REVOKED");

        deviceSseEmitterService.invalidateUser(userId);

        return mapToResponse(perm);
    }

    public void handlePropertyMembershipRevoked(Long userId, Long propertyId, String correlationId) {
        User user = userRepository.findById(userId).orElse(null);
        if (user == null) return;

        Property property = propertyRepository.findById(propertyId).orElse(null);
        String tenantId = property != null ? property.getTenantId() : null;

        List<ControllableDevice> propertyDevices = controllableDeviceRepository.findByPropertyId(propertyId);
        List<Long> deviceIds = propertyDevices.stream().map(ControllableDevice::getId).collect(Collectors.toList());

        if (deviceIds.isEmpty()) {
            deviceSseEmitterService.invalidateUser(userId);
            return;
        }

        List<UserDevicePermission> activePerms = userDevicePermissionRepository.findAllByUserIdAndDeviceIdsWithCommands(userId, deviceIds);

        for (UserDevicePermission perm : activePerms) {
            if (perm.getStatus() == PermissionStatus.ACTIVE) {
                perm.setStatus(PermissionStatus.REVOKED);
                for (UserDeviceCommandPermission cmdPerm : perm.getCommandPermissions()) {
                    cmdPerm.setEffect(PermissionEffect.INHERIT);
                }
                userDevicePermissionRepository.save(perm);

                securityAuditService.recordEvent("USER_DEVICE_PERMISSION_REVOKED", user.getId(), user.getEmail(),
                        tenantId, null, null, correlationId, "SUCCESS",
                        "deviceId=" + perm.getControllableDevice().getId() + ", reason=PROPERTY_MEMBERSHIP_REVOKED");
            }
        }
        deviceSseEmitterService.invalidateUser(userId);
    }

    private AdminUserDevicePermissionResponse mapToResponse(UserDevicePermission perm) {
        List<AdminUserDeviceCommandPermissionResponse> cmdResponses = perm.getCommandPermissions().stream()
                .map(cp -> AdminUserDeviceCommandPermissionResponse.builder()
                        .id(cp.getId())
                        .capabilityCode(cp.getCapabilityCode())
                        .effect(cp.getEffect())
                        .createdAt(cp.getCreatedAt())
                        .updatedAt(cp.getUpdatedAt())
                        .build())
                .collect(Collectors.toList());

        return AdminUserDevicePermissionResponse.builder()
                .id(perm.getId())
                .userId(perm.getUser().getId())
                .userEmail(perm.getUser().getEmail())
                .controllableDeviceId(perm.getControllableDevice().getId())
                .deviceKey(perm.getControllableDevice().getDeviceKey())
                .deviceDisplayName(perm.getControllableDevice().getDisplayName())
                .viewEffect(perm.getViewEffect())
                .controlEffect(perm.getControlEffect())
                .status(perm.getStatus())
                .validFrom(perm.getValidFrom())
                .validUntil(perm.getValidUntil())
                .createdByAdminId(perm.getCreatedByAdmin() != null ? perm.getCreatedByAdmin().getId() : null)
                .createdAt(perm.getCreatedAt())
                .updatedAt(perm.getUpdatedAt())
                .commandOverrides(cmdResponses)
                .build();
    }
}
