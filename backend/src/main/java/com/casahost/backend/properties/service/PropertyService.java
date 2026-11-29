package com.casahost.backend.properties.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.permissions.service.AdminUserDevicePermissionService;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.properties.dto.*;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.tenants.repository.TenantRepository;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import java.util.ArrayList;
import java.util.Collections;

@Service
@RequiredArgsConstructor
@Transactional
public class PropertyService {

    private final PropertyRepository propertyRepository;
    private final PropertyMembershipRepository propertyMembershipRepository;
    private final TenantRepository tenantRepository;
    private final TenantMembershipRepository tenantMembershipRepository;
    private final UserRepository userRepository;
    private final SecurityAuditService securityAuditService;
    private final AdminUserDevicePermissionService adminUserDevicePermissionService;
    private final DeviceSseEmitterService deviceSseEmitterService;
    private final com.casahost.backend.devices.repository.ControllableDeviceRepository controllableDeviceRepository;
    private final com.casahost.backend.devices.repository.ControllerNodeRepository controllerNodeRepository;
    private final com.casahost.backend.alerts.repository.AlertRepository alertRepository;
    private final com.casahost.backend.rooms.repository.RoomRepository roomRepository;
    private final com.casahost.backend.devices.repository.DeviceCapabilityRepository deviceCapabilityRepository;
    private final com.casahost.backend.execution.repository.DeviceControllerBindingRepository deviceControllerBindingRepository;
    private final com.casahost.backend.execution.repository.ControllerOperationalStateRepository controllerOperationalStateRepository;
    private final com.casahost.backend.access.repository.AccessRepository accessRepository;
    private final com.casahost.backend.events.repository.EventRepository eventRepository;

    @Transactional(readOnly = true)
    public com.casahost.backend.properties.dto.AdminPortfolioResponse getPortfolioForAdmin() {
        List<Property> properties = propertyRepository.findAll();

        List<com.casahost.backend.properties.dto.AdminPortfolioResponse.PortfolioItemDto> items = properties.stream().map(p -> {
            String ownerName = p.getOwnerId() != null
                    ? userRepository.findById(p.getOwnerId())
                            .map(u -> (u.getFirstName() + " " + u.getLastName()).trim())
                    .orElse("")
                    : "";

            long devCount = controllableDeviceRepository.findByPropertyId(p.getId()).size();
            long controllerCount = controllerNodeRepository.findByPropertyId(p.getId()).size();
            long alertCount = alertRepository.countByHousingIdAndStatus(p.getId(), "ACTIVE");

            return com.casahost.backend.properties.dto.AdminPortfolioResponse.PortfolioItemDto.builder()
                    .id(p.getId())
                    .name(p.getName())
                    .city(p.getCity() != null ? p.getCity() : "Casablanca")
                    .country(p.getCountry() != null ? p.getCountry() : "Morocco")
                    .ownerName(ownerName)
                    .status(p.getStatus() != null && p.getStatus() == PropertyStatus.ACTIVE ? "LIVE" : "IN_SETUP")
                    .onlineDevices(devCount)
                    .totalDevices(devCount)
                    .totalControllers(controllerCount)
                    .alerts(alertCount)
                    .createdAt(p.getCreatedAt() != null ? p.getCreatedAt().toString() : LocalDateTime.now().toString())
                    .build();
        }).collect(Collectors.toList());

        long liveCount = items.stream().filter(i -> "LIVE".equals(i.getStatus())).count();
        long inSetupCount = items.stream().filter(i -> "IN_SETUP".equals(i.getStatus())).count();
        long pendingCount = items.stream().filter(i -> "PENDING".equals(i.getStatus())).count();

        Map<String, Long> statusCounts = Map.of(
                "LIVE", liveCount,
                "IN_SETUP", inSetupCount,
                "PENDING", pendingCount
        );

        List<String> locations = items.stream().map(com.casahost.backend.properties.dto.AdminPortfolioResponse.PortfolioItemDto::getCity).distinct().collect(Collectors.toList());
        List<String> owners = items.stream().map(com.casahost.backend.properties.dto.AdminPortfolioResponse.PortfolioItemDto::getOwnerName).distinct().collect(Collectors.toList());

        return com.casahost.backend.properties.dto.AdminPortfolioResponse.builder()
                .properties(items)
                .statusCounts(statusCounts)
                .locations(locations)
                .owners(owners)
                .build();
    }

    @Transactional(readOnly = true)
    public List<AdminPropertyResponse> getAllPropertiesForAdmin(String tenantId) {
        List<Property> properties;
        if (tenantId != null && !tenantId.isBlank()) {
            properties = propertyRepository.findByTenantId(tenantId);
        } else {
            properties = propertyRepository.findAll();
        }
        return properties.stream().map(this::toAdminResponse).collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public AdminPropertyResponse getPropertyByIdForAdmin(Long id) {
        Property property = propertyRepository.findById(id)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));
        return toAdminResponse(property);
    }

    public AdminPropertyResponse createProperty(AdminPropertyRequest request, String correlationId) {
        if (request.getOwnerId() == null) {
            throw new CustomException("Owner is required for Property creation", HttpStatus.BAD_REQUEST, "OWNER_REQUIRED");
        }

        User owner = userRepository.findById(request.getOwnerId())
                .orElseThrow(() -> new CustomException("Owner user not found with ID: " + request.getOwnerId(), HttpStatus.BAD_REQUEST, "INVALID_OWNER"));

        List<TenantMembership> ownerMemberships = tenantMembershipRepository.findByUserIdAndStatus(owner.getId(), MembershipStatus.ACTIVE);
        List<String> validTenantIds = ownerMemberships.stream()
                .map(TenantMembership::getTenantId)
                .filter(tenantRepository::existsById)
                .distinct()
                .collect(Collectors.toList());

        // Tenant ownership is derived from the selected Owner's active
        // membership.  The desktop payload is intentionally not trusted for
        // tenant routing, preventing cross-client property assignment.
        if (validTenantIds.isEmpty()) {
            throw new CustomException("Selected Owner has no active tenant membership. Assign the Owner to a Tenant before creating properties.", HttpStatus.BAD_REQUEST, "OWNER_HAS_NO_ACTIVE_TENANT");
        }
        if (validTenantIds.size() > 1) {
            throw new CustomException("Selected Owner belongs to multiple active Client Accounts. Resolve the owner membership before creating a property.", HttpStatus.CONFLICT, "AMBIGUOUS_TENANT_SELECTION");
        }
        String targetTenantId = validTenantIds.get(0);

        Property property = Property.builder()
                .tenantId(targetTenantId)
                .name(request.getName())
                .type(request.getType())
                .address(request.getAddress())
                .city(request.getCity())
                .country(request.getCountry())
                .photoUrl(request.getPhotoUrl())
                .timezone(validateTimezone(request.getTimezone()))
                .status(request.getStatus() != null ? request.getStatus() : PropertyStatus.INACTIVE)
                .ownerId(owner.getId())
                .build();

        Property saved = propertyRepository.save(property);

        PropertyMembership pm = PropertyMembership.builder()
                .userId(owner.getId())
                .propertyId(String.valueOf(saved.getId()))
                .role(PropertyRole.OWNER_PRIMARY)
                .status(MembershipStatus.ACTIVE)
                .validFrom(LocalDateTime.now())
                .build();
        propertyMembershipRepository.save(pm);
        deviceSseEmitterService.invalidateUser(owner.getId());

        securityAuditService.recordEvent("PROPERTY_CREATED", saved.getId(), null, saved.getTenantId(), null, null, correlationId, "SUCCESS", "Name: " + saved.getName() + ", Owner: " + owner.getId());
        return toAdminResponse(saved);
    }

    public AdminPropertyResponse updateProperty(Long id, AdminPropertyRequest request, String correlationId) {
        Property property = propertyRepository.findById(id)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        boolean statusChanged = request.getStatus() != null && request.getStatus() != property.getStatus();
        property.setName(request.getName());
        property.setType(request.getType());
        property.setAddress(request.getAddress());
        property.setCity(request.getCity());
        property.setCountry(request.getCountry());
        if (request.getTimezone() != null) {
            property.setTimezone(validateTimezone(request.getTimezone()));
        }
        if (request.getPhotoUrl() != null) property.setPhotoUrl(request.getPhotoUrl());
        if (request.getStatus() != null) property.setStatus(request.getStatus());

        Property saved = propertyRepository.save(property);
        if (statusChanged) {
            deviceSseEmitterService.invalidateAll();
        }
        securityAuditService.recordEvent(statusChanged ? "PROPERTY_STATUS_CHANGED" : "PROPERTY_UPDATED", saved.getId(), null, saved.getTenantId(), null, null, correlationId, "SUCCESS", "Status: " + saved.getStatus());
        return toAdminResponse(saved);
    }

    @Transactional(readOnly = true)
    public List<PropertyMembershipResponse> getPropertyMemberships(Long propertyId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        List<PropertyMembership> memberships = propertyMembershipRepository.findByPropertyId(String.valueOf(property.getId()));
        return memberships.stream().map(this::toMembershipResponse).collect(Collectors.toList());
    }

    public PropertyMembershipResponse addPropertyMembership(Long propertyId, PropertyMembershipRequest request, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        User user = userRepository.findById(request.getUserId())
                .orElseThrow(() -> new CustomException("User not found", HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

        // Validate user has ACTIVE TenantMembership for property's tenant
        boolean tenantMember = tenantMembershipRepository.findByUserIdAndStatus(user.getId(), MembershipStatus.ACTIVE)
                .stream()
                .anyMatch(tm -> tm.getTenantId().equals(property.getTenantId()));

        if (!tenantMember) {
            throw new CustomException("User must have active TenantMembership for tenant " + property.getTenantId() + " before assigning PropertyMembership", HttpStatus.FORBIDDEN, "TENANT_MEMBERSHIP_REQUIRED");
        }

        String propIdStr = String.valueOf(property.getId());
        PropertyMembership membership = propertyMembershipRepository.findByUserIdAndPropertyId(user.getId(), propIdStr)
                .orElse(PropertyMembership.builder()
                        .userId(user.getId())
                        .propertyId(propIdStr)
                        .build());

        membership.setRole(request.getRole() != null ? request.getRole() : PropertyRole.OWNER_PRIMARY);
        membership.setStatus(MembershipStatus.ACTIVE);
        membership.setValidFrom(request.getValidFrom() != null ? request.getValidFrom() : LocalDateTime.now());
        membership.setValidUntil(request.getValidUntil());

        PropertyMembership saved = propertyMembershipRepository.save(membership);
        deviceSseEmitterService.invalidateUser(user.getId());
        securityAuditService.recordEvent("PROPERTY_MEMBERSHIP_CREATED", user.getId(), user.getEmail(), property.getTenantId(), null, null, correlationId, "SUCCESS", "Role: " + saved.getRole() + ", Property: " + propIdStr);

        return toMembershipResponse(saved);
    }

    public void revokePropertyMembership(Long propertyId, Long membershipId, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        PropertyMembership membership = propertyMembershipRepository.findById(membershipId)
                .orElseThrow(() -> new CustomException("Membership not found", HttpStatus.NOT_FOUND, "MEMBERSHIP_NOT_FOUND"));

        if (!membership.getPropertyId().equals(String.valueOf(property.getId()))) {
            throw new CustomException("Membership does not belong to requested property", HttpStatus.BAD_REQUEST, "INVALID_MEMBERSHIP_PROPERTY");
        }

        // Soft revoke for audit compliance
        membership.setStatus(MembershipStatus.REVOKED);
        propertyMembershipRepository.save(membership);

        // Defense-in-depth: revoke all ACTIVE UserDevicePermissions for this user on devices in this property
        adminUserDevicePermissionService.handlePropertyMembershipRevoked(membership.getUserId(), property.getId(), correlationId);

        securityAuditService.recordEvent("PROPERTY_MEMBERSHIP_REVOKED", membership.getUserId(), null, property.getTenantId(), null, null, correlationId, "SUCCESS", "Membership: " + membershipId);
    }

    public AdminPropertyResponse toAdminResponse(Property p) {
        String ownerName = p.getOwnerId() == null ? "" : userRepository.findById(p.getOwnerId())
                .map(u -> (u.getFirstName() + " " + u.getLastName()).trim()).orElse("");
        return AdminPropertyResponse.builder()
                .id(p.getId())
                .tenantId(p.getTenantId())
                .name(p.getName())
                .type(p.getType())
                .address(p.getAddress())
                .city(p.getCity())
                .country(p.getCountry())
                .photoUrl(p.getPhotoUrl())
                .timezone(p.getTimezone())
                .status(p.getStatus())
                .ownerId(p.getOwnerId())
                .ownerName(ownerName)
                .createdAt(p.getCreatedAt())
                .updatedAt(p.getUpdatedAt())
                .build();
    }

    private String validateTimezone(String value) {
        return PropertyTimezoneValidator.normalize(value);
    }

    public OwnerPropertyResponse toOwnerResponse(Property p) {
        return OwnerPropertyResponse.builder()
                .id(p.getId())
                .name(p.getName())
                .type(p.getType())
                .address(p.getAddress())
                .city(p.getCity())
                .country(p.getCountry())
                .photoUrl(p.getPhotoUrl())
                .timezone(p.getTimezone())
                .status(p.getStatus())
                .createdAt(p.getCreatedAt())
                .updatedAt(p.getUpdatedAt())
                .build();
    }

    private PropertyMembershipResponse toMembershipResponse(PropertyMembership pm) {
        User user = userRepository.findById(pm.getUserId()).orElse(null);
        return PropertyMembershipResponse.builder()
                .id(pm.getId())
                .userId(pm.getUserId())
                .propertyId(pm.getPropertyId())
                .role(pm.getRole())
                .status(pm.getStatus())
                .userEmail(user != null ? user.getEmail() : null)
                .userFirstName(user != null ? user.getFirstName() : null)
                .userLastName(user != null ? user.getLastName() : null)
                .validFrom(pm.getValidFrom())
                .validUntil(pm.getValidUntil())
                .createdAt(pm.getCreatedAt())
                .updatedAt(pm.getUpdatedAt())
                .build();
    }

    @Transactional(readOnly = true)
    public ActivationReadinessResponse getActivationReadiness(Long propertyId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        List<String> blockers = new ArrayList<>();
        List<String> warnings = new ArrayList<>();

        // 1. Property Details & Owner
        User owner = property.getOwnerId() != null ? userRepository.findById(property.getOwnerId()).orElse(null) : null;
        boolean ownerReady = owner != null;
        if (!ownerReady) {
            blockers.add("Property owner is not configured.");
        }
        String ownerName = owner != null ? (owner.getFirstName() + " " + owner.getLastName()).trim() : "None";
        String location = (property.getCity() != null ? property.getCity() : "Casablanca") + ", " + (property.getCountry() != null ? property.getCountry() : "Morocco");

        boolean propDetailsReady = property.getName() != null && !property.getName().isBlank() && ownerReady;
        ActivationReadinessResponse.PropertySummaryDto propSummary = ActivationReadinessResponse.PropertySummaryDto.builder()
                .ready(propDetailsReady)
                .name(property.getName())
                .code(property.getTenantId())
                .ownerName(ownerName)
                .location(location)
                .status(property.getStatus() == PropertyStatus.ACTIVE ? "LIVE" : "IN_SETUP")
                .build();

        // 2. Rooms
        List<com.casahost.backend.rooms.entity.Room> rooms = roomRepository.findByPropertyId(propertyId);
        boolean roomsReady = !rooms.isEmpty();
        if (!roomsReady) {
            blockers.add("No rooms configured. At least 1 room is required.");
        }
        List<String> roomNames = rooms.stream().map(com.casahost.backend.rooms.entity.Room::getName).collect(Collectors.toList());
        ActivationReadinessResponse.RoomsSummaryDto roomsSummary = ActivationReadinessResponse.RoomsSummaryDto.builder()
                .ready(roomsReady)
                .count(rooms.size())
                .roomNames(roomNames)
                .build();

        // 3. Controllers
        List<com.casahost.backend.devices.entity.ControllerNode> controllers = controllerNodeRepository.findByPropertyId(propertyId);
        boolean controllersReady = !controllers.isEmpty();
        if (!controllersReady) {
            blockers.add("No controller nodes configured. At least 1 controller is required.");
        }

        List<ActivationReadinessResponse.ControllerItemDto> controllerItems = new ArrayList<>();
        int onlineControllers = 0;
        for (var node : controllers) {
            var state = controllerOperationalStateRepository.findByControllerNodeId(node.getId()).orElse(null);
            boolean isOnline = state != null && state.getAvailabilityStatus() == com.casahost.backend.execution.entity.ControllerAvailability.ONLINE;
            if (isOnline) onlineControllers++;

            Long appliedVer = state != null ? state.getAppliedConfigurationVersion() : null;
            boolean nodeAcked = appliedVer != null && appliedVer.equals(node.getConfigurationVersion());

            controllerItems.add(ActivationReadinessResponse.ControllerItemDto.builder()
                    .id(node.getId())
                    .controllerKey(node.getControllerKey())
                    .name(node.getName())
                    .controllerType(node.getControllerType().name())
                    .availability(isOnline ? "ONLINE" : "OFFLINE")
                    .configurationVersion(node.getConfigurationVersion())
                    .appliedConfigurationVersion(appliedVer)
                    .ready(isOnline && nodeAcked)
                    .build());
        }

        if (onlineControllers < controllers.size()) {
            warnings.add(String.format("%d of %d controllers are currently OFFLINE (Awaiting hardware connection).", controllers.size() - onlineControllers, controllers.size()));
        }

        ActivationReadinessResponse.ControllersSummaryDto controllersSummary = ActivationReadinessResponse.ControllersSummaryDto.builder()
                .ready(controllersReady)
                .count(controllers.size())
                .items(controllerItems)
                .build();

        // 4. Devices
        List<com.casahost.backend.devices.entity.ControllableDevice> devices = controllableDeviceRepository.findByPropertyId(propertyId);
        boolean devicesExist = !devices.isEmpty();
        boolean allDevicesAssignedToController = devicesExist && devices.stream().allMatch(d -> d.getControllerNodeId() != null);

        if (!devicesExist) {
            blockers.add("No controllable devices configured. At least 1 device is required.");
        } else if (!allDevicesAssignedToController) {
            blockers.add("One or more devices are not assigned to a ControllerNode.");
        }

        List<ActivationReadinessResponse.DeviceItemDto> deviceItems = new ArrayList<>();
        Map<Long, String> roomNameMap = rooms.stream().collect(Collectors.toMap(com.casahost.backend.rooms.entity.Room::getId, com.casahost.backend.rooms.entity.Room::getName, (a, b) -> a));
        Map<Long, String> controllerNameMap = controllers.stream().collect(Collectors.toMap(com.casahost.backend.devices.entity.ControllerNode::getId, com.casahost.backend.devices.entity.ControllerNode::getName, (a, b) -> a));

        for (var dev : devices) {
            boolean devReady = dev.getControllerNodeId() != null && (dev.getDeviceType() == com.casahost.backend.devices.entity.DeviceType.ENERGY_METER || dev.getRoomId() != null);
            deviceItems.add(ActivationReadinessResponse.DeviceItemDto.builder()
                    .id(dev.getId())
                    .displayName(dev.getDisplayName())
                    .deviceType(dev.getDeviceType().name())
                    .roomName(dev.getRoomId() != null ? roomNameMap.getOrDefault(dev.getRoomId(), "Unassigned") : "N/A (Property-level)")
                    .controllerName(dev.getControllerNodeId() != null ? controllerNameMap.getOrDefault(dev.getControllerNodeId(), "Unassigned") : "Unassigned")
                    .ready(devReady)
                    .build());
        }

        boolean devicesReady = devicesExist && allDevicesAssignedToController;
        ActivationReadinessResponse.DevicesSummaryDto devicesSummary = ActivationReadinessResponse.DevicesSummaryDto.builder()
                .ready(devicesReady)
                .count(devices.size())
                .items(deviceItems)
                .build();

        // 5. Capabilities
        List<Long> deviceIds = devices.stream().map(com.casahost.backend.devices.entity.ControllableDevice::getId).collect(Collectors.toList());
        List<com.casahost.backend.devices.entity.DeviceCapability> allCaps = deviceIds.isEmpty() ? Collections.emptyList() : deviceCapabilityRepository.findAllByControllableDeviceIdIn(deviceIds);
        boolean capsValid = devicesExist && !allCaps.isEmpty();
        if (devicesExist && allCaps.isEmpty()) {
            blockers.add("Devices have no valid capabilities configured.");
        }
        ActivationReadinessResponse.CapabilitiesSummaryDto capsSummary = ActivationReadinessResponse.CapabilitiesSummaryDto.builder()
                .ready(capsValid)
                .count(allCaps.size())
                .valid(capsValid)
                .build();

        // 6. Bindings
        List<com.casahost.backend.execution.entity.DeviceControllerBinding> bindings = deviceIds.isEmpty() ? Collections.emptyList() : deviceControllerBindingRepository.findByControllableDeviceIdIn(deviceIds);
        boolean bindingsReady = devicesExist && bindings.size() == devices.size();
        if (devicesExist && bindings.size() < devices.size()) {
            blockers.add(String.format("Technical bindings incomplete (%d of %d devices bound).", bindings.size(), devices.size()));
        }
        ActivationReadinessResponse.BindingsSummaryDto bindingsSummary = ActivationReadinessResponse.BindingsSummaryDto.builder()
                .ready(bindingsReady)
                .configuredCount(bindings.size())
                .totalDevices(devices.size())
                .build();

        // 7. Connectivity & Owner Summaries
        boolean connectivityReady = !controllers.isEmpty() && onlineControllers == controllers.size();
        ActivationReadinessResponse.ConnectivitySummaryDto connectivitySummary = ActivationReadinessResponse.ConnectivitySummaryDto.builder()
                .ready(connectivityReady)
                .onlineCount(onlineControllers)
                .totalControllers(controllers.size())
                .build();

        ActivationReadinessResponse.OwnerSummaryDto ownerSummary = ActivationReadinessResponse.OwnerSummaryDto.builder()
                .ready(ownerReady)
                .name(ownerName)
                .email(owner != null ? owner.getEmail() : "")
                .pinConfigured(owner != null)
                .build();

        // Calculate Readiness Score across 6 mandatory configuration groups
        int passedGroups = 0;
        if (propDetailsReady) passedGroups++;
        if (roomsReady) passedGroups++;
        if (controllersReady) passedGroups++;
        if (devicesReady) passedGroups++;
        if (capsValid) passedGroups++;
        if (bindingsReady) passedGroups++;

        int readinessScore = (passedGroups * 100) / 6;
        boolean configurationReady = (passedGroups == 6);
        boolean operationalReady = configurationReady && connectivityReady;

        return ActivationReadinessResponse.builder()
                .propertyId(propertyId)
                .configurationReady(configurationReady)
                .operationalReady(operationalReady)
                .readinessScore(readinessScore)
                .property(propSummary)
                .rooms(roomsSummary)
                .controllers(controllersSummary)
                .devices(devicesSummary)
                .capabilities(capsSummary)
                .bindings(bindingsSummary)
                .connectivity(connectivitySummary)
                .owner(ownerSummary)
                .blockers(blockers)
                .warnings(warnings)
                .build();
    }

    public AdminPropertyResponse activateProperty(Long propertyId, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        ActivationReadinessResponse readiness = getActivationReadiness(propertyId);
        if (!readiness.isConfigurationReady()) {
            String blockerText = String.join("; ", readiness.getBlockers());
            throw new CustomException("Cannot activate property. Configuration incomplete: " + blockerText, HttpStatus.CONFLICT, "ACTIVATION_BLOCKED");
        }

        property.setStatus(PropertyStatus.ACTIVE);
        Property saved = propertyRepository.save(property);
        deviceSseEmitterService.invalidateAll();

        securityAuditService.recordEvent(
                "PROPERTY_ACTIVATED",
                saved.getId(),
                null,
                saved.getTenantId(),
                null,
                null,
                correlationId,
                "SUCCESS",
                "Activated property: " + saved.getName()
        );

        return toAdminResponse(saved);
    }

    @Transactional
    public AdminPropertyResponse archiveProperty(Long propertyId, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        property.setStatus(PropertyStatus.INACTIVE);
        Property saved = propertyRepository.save(property);
        deviceSseEmitterService.invalidateAll();

        securityAuditService.recordEvent(
                "PROPERTY_ARCHIVED",
                saved.getId(),
                null,
                saved.getTenantId(),
                null,
                null,
                correlationId,
                "SUCCESS",
                "Archived property: " + saved.getName()
        );

        return toAdminResponse(saved);
    }

    private final com.casahost.backend.devices.repository.DeviceRepository deviceRepository;

    @Transactional
    public void deleteProperty(Long propertyId, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        // 1. Delete legacy devices
        if (deviceRepository != null) {
            var legacyDevs = deviceRepository.findByHousingId(propertyId);
            if (!legacyDevs.isEmpty()) deviceRepository.deleteAll(legacyDevs);
        }

        // 2. Delete controllable devices & capabilities
        var devList = controllableDeviceRepository.findByPropertyId(propertyId);
        if (!devList.isEmpty()) controllableDeviceRepository.deleteAll(devList);

        // 3. Delete controller nodes
        var ctrlList = controllerNodeRepository.findByPropertyId(propertyId);
        if (!ctrlList.isEmpty()) controllerNodeRepository.deleteAll(ctrlList);

        // 4. Delete alerts, access, events
        if (alertRepository != null) {
            var alerts = alertRepository.findByHousingId(propertyId);
            if (!alerts.isEmpty()) alertRepository.deleteAll(alerts);
        }
        if (accessRepository != null) {
            var accesses = accessRepository.findByHousingId(propertyId);
            if (!accesses.isEmpty()) accessRepository.deleteAll(accesses);
        }
        if (eventRepository != null) {
            var events = eventRepository.findByHousingId(propertyId);
            if (!events.isEmpty()) eventRepository.deleteAll(events);
        }

        // 5. Delete rooms
        List<com.casahost.backend.rooms.entity.Room> rooms = roomRepository.findByPropertyId(propertyId);
        if (!rooms.isEmpty()) roomRepository.deleteAll(rooms);

        // 6. Delete property memberships
        List<PropertyMembership> memberships = propertyMembershipRepository.findByPropertyId(String.valueOf(propertyId));
        if (!memberships.isEmpty()) propertyMembershipRepository.deleteAll(memberships);

        // 7. Delete property itself
        propertyRepository.delete(property);
        deviceSseEmitterService.invalidateAll();

        securityAuditService.recordEvent(
                "PROPERTY_DELETED",
                propertyId,
                null,
                property.getTenantId(),
                null,
                null,
                correlationId,
                "SUCCESS",
                "Deleted disposable property: " + property.getName()
        );
    }
}
