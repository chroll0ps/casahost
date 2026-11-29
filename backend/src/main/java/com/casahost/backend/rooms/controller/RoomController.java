package com.casahost.backend.rooms.controller;

import com.casahost.backend.common.response.ApiResponse;
import com.casahost.backend.rooms.dto.RoomRequest;
import com.casahost.backend.rooms.dto.RoomResponse;
import com.casahost.backend.rooms.service.RoomService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * @deprecated Legacy Room controller. Use /api/admin/properties/{propertyId}/rooms or /api/owner/rooms instead.
 */
@Deprecated
@RestController
@RequestMapping("/api/rooms")
@RequiredArgsConstructor
@Tag(name = "Legacy Room Management", description = "Deprecated endpoints for legacy room management")
public class RoomController {

    private final RoomService roomService;

    @GetMapping
    @Operation(summary = "Get all rooms")
    public ResponseEntity<ApiResponse<List<RoomResponse>>> getAllRooms() {
        return ResponseEntity.ok(ApiResponse.success(roomService.getAllRooms()));
    }

    @GetMapping("/housing/{housingId}")
    @Operation(summary = "Get rooms by Housing ID")
    public ResponseEntity<ApiResponse<List<RoomResponse>>> getRoomsByHousingId(@PathVariable Long housingId) {
        return ResponseEntity.ok(ApiResponse.success(roomService.getRoomsByHousingId(housingId)));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get room by ID")
    public ResponseEntity<ApiResponse<RoomResponse>> getRoomById(@PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.success(roomService.getRoomById(id)));
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'OWNER')")
    @Operation(summary = "Create a new room (Admin/Owner only)")
    public ResponseEntity<ApiResponse<RoomResponse>> createRoom(@Valid @RequestBody RoomRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success(roomService.createRoom(request), "Room created successfully"));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAnyRole('ADMIN', 'OWNER')")
    @Operation(summary = "Update room details (Admin/Owner only)")
    public ResponseEntity<ApiResponse<RoomResponse>> updateRoom(@PathVariable Long id, @Valid @RequestBody RoomRequest request) {
        return ResponseEntity.ok(ApiResponse.success(roomService.updateRoom(id, request), "Room updated successfully"));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAnyRole('ADMIN', 'OWNER')")
    @Operation(summary = "Delete a room (Admin/Owner only)")
    public ResponseEntity<ApiResponse<Void>> deleteRoom(@PathVariable Long id) {
        roomService.deleteRoom(id);
        return ResponseEntity.ok(ApiResponse.success(null, "Room deleted successfully"));
    }
}
