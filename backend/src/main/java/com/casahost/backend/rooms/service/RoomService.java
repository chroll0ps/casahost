package com.casahost.backend.rooms.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.devices.repository.ControllerNodeRepository;
import com.casahost.backend.devices.repository.DeviceRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.rooms.dto.AdminRoomRequest;
import com.casahost.backend.rooms.dto.AdminRoomResponse;
import com.casahost.backend.rooms.dto.OwnerRoomResponse;
import com.casahost.backend.rooms.entity.Room;
import com.casahost.backend.rooms.repository.RoomRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Transactional
public class RoomService {

    private final RoomRepository roomRepository;
    private final PropertyRepository propertyRepository;
    private final DeviceRepository deviceRepository;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final ControllerNodeRepository controllerNodeRepository;
    private final SecurityAuditService securityAuditService;

    @Transactional(readOnly = true)
    public List<AdminRoomResponse> getRoomsForPropertyAdmin(Long propertyId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        List<Room> rooms = roomRepository.findByPropertyId(property.getId());
        return rooms.stream().map(this::toAdminResponse).collect(Collectors.toList());
    }

    public AdminRoomResponse createRoomAdmin(Long propertyId, AdminRoomRequest request, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        Room room = Room.builder()
                .propertyId(property.getId())
                .name(request.getName())
                .type(request.getType())
                .boxId(request.getBoxId())
                .build();

        Room saved = roomRepository.save(room);
        securityAuditService.recordEvent("ROOM_CREATED", saved.getId(), null, property.getTenantId(), null, null, correlationId, "SUCCESS", "Name: " + saved.getName() + ", Property: " + propertyId);
        return toAdminResponse(saved);
    }

    public AdminRoomResponse updateRoomAdmin(Long propertyId, Long roomId, AdminRoomRequest request, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        Room room = roomRepository.findByIdAndPropertyId(roomId, property.getId())
                .orElseThrow(() -> new CustomException("Room not found in requested property", HttpStatus.NOT_FOUND, "ROOM_NOT_FOUND"));

        room.setName(request.getName());
        room.setType(request.getType());
        if (request.getBoxId() != null) room.setBoxId(request.getBoxId());

        Room saved = roomRepository.save(room);
        securityAuditService.recordEvent("ROOM_UPDATED", saved.getId(), null, property.getTenantId(), null, null, correlationId, "SUCCESS", "Name: " + saved.getName());
        return toAdminResponse(saved);
    }

    public void deleteRoomAdmin(Long propertyId, Long roomId, String correlationId) {
        Property property = propertyRepository.findById(propertyId)
                .orElseThrow(() -> new CustomException("Property not found", HttpStatus.NOT_FOUND, "PROPERTY_NOT_FOUND"));

        Room room = roomRepository.findByIdAndPropertyId(roomId, property.getId())
                .orElseThrow(() -> new CustomException("Room not found in requested property", HttpStatus.NOT_FOUND, "ROOM_NOT_FOUND"));

        // Safety check: block room deletion when devices or controller nodes exist
        if (deviceRepository.countByRoomId(roomId) > 0 || controllableDeviceRepository.countByRoomId(roomId) > 0 || controllerNodeRepository.countByRoomId(roomId) > 0) {
            throw new CustomException("Cannot delete room with assigned devices", HttpStatus.CONFLICT, "ROOM_REFERENCED_BY_DEVICES");
        }

        roomRepository.delete(room);
        securityAuditService.recordEvent("ROOM_DELETED", roomId, null, property.getTenantId(), null, null, correlationId, "SUCCESS", "Room ID: " + roomId);
    }

    public AdminRoomResponse toAdminResponse(Room r) {
        return AdminRoomResponse.builder()
                .id(r.getId())
                .propertyId(r.getPropertyId())
                .name(r.getName())
                .type(r.getType())
                .boxId(r.getBoxId())
                .createdAt(r.getCreatedAt())
                .updatedAt(r.getUpdatedAt())
                .build();
    }

    public OwnerRoomResponse toOwnerResponse(Room r) {
        return OwnerRoomResponse.builder()
                .id(r.getId())
                .propertyId(r.getPropertyId())
                .name(r.getName())
                .type(r.getType())
                .createdAt(r.getCreatedAt())
                .updatedAt(r.getUpdatedAt())
                .build();
    }

    // ==========================================
    // LEGACY COMPATIBILITY METHODS
    // ==========================================

    @Transactional(readOnly = true)
    public List<com.casahost.backend.rooms.dto.RoomResponse> getAllRooms() {
        return roomRepository.findAll().stream().map(this::toLegacyResponse).collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<com.casahost.backend.rooms.dto.RoomResponse> getRoomsByHousingId(Long housingId) {
        return roomRepository.findByPropertyId(housingId).stream().map(this::toLegacyResponse).collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public com.casahost.backend.rooms.dto.RoomResponse getRoomById(Long id) {
        Room r = roomRepository.findById(id)
                .orElseThrow(() -> new CustomException("Room not found", HttpStatus.NOT_FOUND, "ROOM_NOT_FOUND"));
        return toLegacyResponse(r);
    }

    public com.casahost.backend.rooms.dto.RoomResponse createRoom(com.casahost.backend.rooms.dto.RoomRequest request) {
        Room room = Room.builder()
                .propertyId(request.getHousingId())
                .name(request.getName())
                .type(com.casahost.backend.rooms.entity.RoomType.valueOf(request.getType()))
                .boxId(request.getBoxId())
                .build();
        Room saved = roomRepository.save(room);
        return toLegacyResponse(saved);
    }

    public com.casahost.backend.rooms.dto.RoomResponse updateRoom(Long id, com.casahost.backend.rooms.dto.RoomRequest request) {
        Room room = roomRepository.findById(id)
                .orElseThrow(() -> new CustomException("Room not found", HttpStatus.NOT_FOUND, "ROOM_NOT_FOUND"));
        room.setName(request.getName());
        if (request.getType() != null) room.setType(com.casahost.backend.rooms.entity.RoomType.valueOf(request.getType()));
        if (request.getBoxId() != null) room.setBoxId(request.getBoxId());
        Room saved = roomRepository.save(room);
        return toLegacyResponse(saved);
    }

    public void deleteRoom(Long id) {
        Room room = roomRepository.findById(id)
                .orElseThrow(() -> new CustomException("Room not found", HttpStatus.NOT_FOUND, "ROOM_NOT_FOUND"));
        
        if (deviceRepository.countByRoomId(id) > 0 || controllableDeviceRepository.countByRoomId(id) > 0 || controllerNodeRepository.countByRoomId(id) > 0) {
            throw new CustomException("Cannot delete room with assigned devices", HttpStatus.CONFLICT, "ROOM_REFERENCED_BY_DEVICES");
        }
        
        roomRepository.delete(room);
    }

    private com.casahost.backend.rooms.dto.RoomResponse toLegacyResponse(Room r) {
        return com.casahost.backend.rooms.dto.RoomResponse.builder()
                .id(r.getId())
                .name(r.getName())
                .type(r.getType() != null ? r.getType().name() : "OTHER")
                .housingId(r.getPropertyId())
                .boxId(r.getBoxId())
                .createdAt(r.getCreatedAt())
                .updatedAt(r.getUpdatedAt())
                .build();
    }
}
