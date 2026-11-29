package com.casahost.backend.rooms.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.rooms.dto.AdminRoomRequest;
import com.casahost.backend.rooms.dto.AdminRoomResponse;
import com.casahost.backend.rooms.service.RoomService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/admin/properties/{propertyId}/rooms")
@RequiredArgsConstructor
@PreAuthorize("hasRole('SUPER_ADMIN') or hasRole('ADMIN')")
@Tag(name = "Admin Rooms API", description = "Property-scoped administrative operations for Room configuration")
@SecurityRequirement(name = "bearerAuth")
public class AdminRoomController extends BaseController {

    private final RoomService roomService;

    @GetMapping
    @Operation(summary = "List rooms for property")
    public ResponseEntity<List<AdminRoomResponse>> getRoomsForProperty(@PathVariable Long propertyId) {
        return ResponseEntity.ok(roomService.getRoomsForPropertyAdmin(propertyId));
    }

    @PostMapping
    @Operation(summary = "Create room for property")
    public ResponseEntity<AdminRoomResponse> createRoom(@PathVariable Long propertyId, @Valid @RequestBody AdminRoomRequest request) {
        AdminRoomResponse response = roomService.createRoomAdmin(propertyId, request, getCorrelationId());
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PatchMapping("/{roomId}")
    @Operation(summary = "Update room details")
    public ResponseEntity<AdminRoomResponse> updateRoom(
            @PathVariable Long propertyId,
            @PathVariable Long roomId,
            @Valid @RequestBody AdminRoomRequest request
    ) {
        return ResponseEntity.ok(roomService.updateRoomAdmin(propertyId, roomId, request, getCorrelationId()));
    }

    @DeleteMapping("/{roomId}")
    @Operation(summary = "Delete room safely", description = "Hard deletes unreferenced room; returns 409 Conflict if hardware devices reference room")
    public ResponseEntity<Void> deleteRoom(@PathVariable Long propertyId, @PathVariable Long roomId) {
        roomService.deleteRoomAdmin(propertyId, roomId, getCorrelationId());
        return ResponseEntity.noContent().build();
    }
}
