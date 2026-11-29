package com.casahost.backend.rooms.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.rooms.dto.OwnerRoomResponse;
import com.casahost.backend.rooms.entity.Room;
import com.casahost.backend.rooms.service.RoomService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.stream.Collectors;

@RestController
@RequiredArgsConstructor
@Tag(name = "Owner Rooms API", description = "Server-authorized Room access endpoints for CASAHOST Owner Web")
@SecurityRequirement(name = "bearerAuth")
public class OwnerRoomController extends BaseController {

    private final OwnerPropertyAccessService ownerPropertyAccessService;
    private final RoomService roomService;

    @GetMapping("/api/owner/rooms")
    @Operation(summary = "Get all authorized rooms across accessible properties for current Owner", description = "Single server-filtered endpoint eliminating N+1 frontend queries")
    public ResponseEntity<List<OwnerRoomResponse>> getAllAuthorizedRooms() {
        Long userId = getCurrentUserId();
        List<Room> rooms = ownerPropertyAccessService.getAuthorizedRoomsForOwner(userId);
        return ResponseEntity.ok(rooms.stream().map(roomService::toOwnerResponse).collect(Collectors.toList()));
    }

    @GetMapping("/api/owner/properties/{propertyId}/rooms")
    @Operation(summary = "Get authorized rooms for a specific property")
    public ResponseEntity<List<OwnerRoomResponse>> getRoomsForProperty(@PathVariable Long propertyId) {
        Long userId = getCurrentUserId();
        List<Room> rooms = ownerPropertyAccessService.getAuthorizedRoomsForProperty(userId, propertyId);
        return ResponseEntity.ok(rooms.stream().map(roomService::toOwnerResponse).collect(Collectors.toList()));
    }

    @GetMapping("/api/owner/rooms/{roomId}")
    @Operation(summary = "Get authorized room detail")
    public ResponseEntity<OwnerRoomResponse> getRoomById(@PathVariable Long roomId) {
        Long userId = getCurrentUserId();
        Room room = ownerPropertyAccessService.getAuthorizedRoomForOwner(userId, roomId);
        return ResponseEntity.ok(roomService.toOwnerResponse(room));
    }
}
