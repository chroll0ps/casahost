package com.casahost.backend.guestaccess.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.DeviceCapabilityRepository;
import com.casahost.backend.devices.service.DeviceCapabilityValidationService;
import com.casahost.backend.guestaccess.dto.AccessPointDetailResponse;
import com.casahost.backend.guestaccess.dto.AccessPointSummaryResponse;
import com.casahost.backend.guestaccess.dto.CreateAccessPointRequest;
import com.casahost.backend.guestaccess.dto.UpdateAccessPointRequest;
import com.casahost.backend.guestaccess.entity.AccessPoint;
import com.casahost.backend.guestaccess.entity.AccessPointType;
import com.casahost.backend.guestaccess.repository.AccessPointRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.rooms.repository.RoomRepository;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class AccessPointService {

    private final AccessPointRepository accessPointRepository;
    private final ControllableDeviceRepository deviceRepository;
    private final DeviceCapabilityRepository capabilityRepository;
    private final DeviceCapabilityValidationService capabilityValidationService;
    private final RoomRepository roomRepository;
    private final GuestAccessOwnerAuthorizationService authorizationService;
    private final UserRepository userRepository;
    private final SecurityAuditService securityAuditService;

    @Transactional(readOnly = true)
    public List<AccessPointSummaryResponse> list(Long userId, Long propertyId, Boolean active, int limit) {
        authorizationService.requireManagerProperty(userId, propertyId);
        PageRequest page = PageRequest.of(0, boundedLimit(limit));
        List<AccessPoint> points = active == null
                ? accessPointRepository.findByPropertyIdOrderByDisplayNameAsc(propertyId, page)
                : accessPointRepository.findByPropertyIdAndActiveOrderByDisplayNameAsc(propertyId, active, page);
        return points.stream().map(this::toSummary).toList();
    }

    @Transactional(readOnly = true)
    public AccessPointDetailResponse get(Long userId, Long propertyId, Long accessPointId) {
        authorizationService.requireManagerProperty(userId, propertyId);
        return toDetail(findPoint(propertyId, accessPointId));
    }

    @Transactional
    public AccessPointDetailResponse create(Long userId, Long propertyId, CreateAccessPointRequest request) {
        Property property = authorizationService.requireManagerProperty(userId, propertyId);
        ControllableDevice device = validateDevice(propertyId, request.getDeviceId(), null);
        validateRoom(propertyId, request.getRoomId());
        AccessPoint point = AccessPoint.builder()
                .propertyId(propertyId)
                .roomId(request.getRoomId())
                .deviceId(device.getId())
                .displayName(requiredName(request.getDisplayName()))
                .type(AccessPointType.DOOR)
                .active(true)
                .build();
        AccessPoint saved = accessPointRepository.saveAndFlush(point);
        audit("ACCESS_POINT_CREATED", userId, property, "accessPointId=" + saved.getId());
        return toDetail(saved);
    }

    @Transactional
    public AccessPointDetailResponse update(Long userId, Long propertyId, Long accessPointId, UpdateAccessPointRequest request) {
        Property property = authorizationService.requireManagerProperty(userId, propertyId);
        AccessPoint point = findPoint(propertyId, accessPointId);
        ControllableDevice device = validateDevice(propertyId, request.getDeviceId(), point.getId());
        validateRoom(propertyId, request.getRoomId());
        point.setDisplayName(requiredName(request.getDisplayName()));
        point.setRoomId(request.getRoomId());
        point.setDeviceId(device.getId());
        AccessPoint saved = accessPointRepository.saveAndFlush(point);
        audit("ACCESS_POINT_UPDATED", userId, property, "accessPointId=" + saved.getId());
        return toDetail(saved);
    }

    @Transactional
    public AccessPointDetailResponse setActive(Long userId, Long propertyId, Long accessPointId, boolean active) {
        Property property = authorizationService.requireManagerProperty(userId, propertyId);
        AccessPoint point = findPoint(propertyId, accessPointId);
        if (active) {
            validateDevice(propertyId, point.getDeviceId(), point.getId());
        }
        if (point.isActive() != active) {
            point.setActive(active);
            accessPointRepository.saveAndFlush(point);
            audit(active ? "ACCESS_POINT_ACTIVATED" : "ACCESS_POINT_DEACTIVATED", userId, property,
                    "accessPointId=" + point.getId());
        }
        return toDetail(point);
    }

    private ControllableDevice validateDevice(Long propertyId, Long deviceId, Long currentPointId) {
        ControllableDevice device = deviceRepository.findByIdAndPropertyId(deviceId, propertyId)
                .orElseThrow(() -> new CustomException("Access point device not found", HttpStatus.UNPROCESSABLE_ENTITY, "ACCESS_POINT_DEVICE_NOT_FOUND"));
        if (device.getConfigurationStatus() != ConfigurationStatus.ACTIVE) {
            throw new CustomException("Access point device must be active", HttpStatus.UNPROCESSABLE_ENTITY, "ACCESS_POINT_DEVICE_INACTIVE");
        }
        if (device.getDeviceType() != DeviceType.DOOR_LOCK) {
            throw new CustomException("Access points require a DOOR_LOCK device", HttpStatus.UNPROCESSABLE_ENTITY, "ACCESS_POINT_DEVICE_TYPE_INVALID");
        }
        capabilityValidationService.validateCapabilityForDeviceType(DeviceType.DOOR_LOCK, CapabilityCode.UNLOCK);
        if (capabilityRepository.findByControllableDeviceIdAndCapabilityCode(device.getId(), CapabilityCode.UNLOCK).isEmpty()) {
            throw new CustomException("Access point device must expose UNLOCK capability", HttpStatus.UNPROCESSABLE_ENTITY, "ACCESS_POINT_UNLOCK_CAPABILITY_REQUIRED");
        }
        if (currentPointId == null ? accessPointRepository.existsByDeviceId(device.getId())
                : accessPointRepository.existsByDeviceIdAndIdNot(device.getId(), currentPointId)) {
            throw new CustomException("This device is already assigned to an access point", HttpStatus.CONFLICT, "ACCESS_POINT_DEVICE_IN_USE");
        }
        return device;
    }

    private void validateRoom(Long propertyId, Long roomId) {
        if (roomId != null && roomRepository.findByIdAndPropertyId(roomId, propertyId).isEmpty()) {
            throw new CustomException("Room does not belong to this property", HttpStatus.UNPROCESSABLE_ENTITY, "ACCESS_POINT_ROOM_PROPERTY_MISMATCH");
        }
    }

    private AccessPoint findPoint(Long propertyId, Long accessPointId) {
        return accessPointRepository.findByIdAndPropertyId(accessPointId, propertyId)
                .orElseThrow(() -> new CustomException("Access point not found", HttpStatus.NOT_FOUND, "ACCESS_POINT_NOT_FOUND"));
    }

    private AccessPointSummaryResponse toSummary(AccessPoint point) {
        return AccessPointSummaryResponse.builder()
                .id(point.getId()).propertyId(point.getPropertyId()).roomId(point.getRoomId())
                .deviceId(point.getDeviceId()).displayName(point.getDisplayName()).type(point.getType())
                .active(point.isActive()).createdAt(point.getCreatedAt()).updatedAt(point.getUpdatedAt()).build();
    }

    private AccessPointDetailResponse toDetail(AccessPoint point) {
        return AccessPointDetailResponse.builder()
                .id(point.getId()).propertyId(point.getPropertyId()).roomId(point.getRoomId())
                .deviceId(point.getDeviceId()).displayName(point.getDisplayName()).type(point.getType())
                .active(point.isActive()).createdAt(point.getCreatedAt()).updatedAt(point.getUpdatedAt()).build();
    }

    private String requiredName(String value) {
        if (value == null || value.trim().isEmpty() || value.trim().length() > 120) {
            throw new CustomException("Access point display name is required and must be at most 120 characters",
                    HttpStatus.UNPROCESSABLE_ENTITY, "INVALID_ACCESS_POINT_NAME");
        }
        return value.trim();
    }

    private void audit(String type, Long userId, Property property, String details) {
        User user = userRepository.findById(userId).orElse(null);
        securityAuditService.recordEvent(type, userId, user == null ? null : user.getEmail(), property.getTenantId(),
                null, null, UUID.randomUUID().toString(), "SUCCESS", details);
    }

    private int boundedLimit(int limit) {
        return Math.max(1, Math.min(limit <= 0 ? 50 : limit, 200));
    }
}
