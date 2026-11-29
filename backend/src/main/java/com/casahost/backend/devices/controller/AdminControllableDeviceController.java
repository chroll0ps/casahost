package com.casahost.backend.devices.controller;

import com.casahost.backend.common.response.ApiResponse;
import com.casahost.backend.devices.dto.AdminControllableDeviceRequest;
import com.casahost.backend.devices.dto.AdminControllableDeviceResponse;
import com.casahost.backend.devices.service.ControllableDeviceService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequiredArgsConstructor
@Tag(name = "Admin Controllable Devices", description = "Endpoints for managing logical controllable equipment in properties and rooms")
public class AdminControllableDeviceController {

    private final ControllableDeviceService controllableDeviceService;

    @GetMapping("/api/admin/devices")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPER_ADMIN')")
    @Operation(summary = "List all controllable devices globally for Admin")
    public ResponseEntity<ApiResponse<List<AdminControllableDeviceResponse>>> getAllDevicesGlobally() {
        List<AdminControllableDeviceResponse> devices = controllableDeviceService.getAllDevices();
        return ResponseEntity.ok(ApiResponse.success(devices, "All controllable devices retrieved successfully"));
    }

    @GetMapping("/api/admin/properties/{propertyId}/devices")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPER_ADMIN')")
    @Operation(summary = "List all controllable devices in a property")
    public ResponseEntity<ApiResponse<List<AdminControllableDeviceResponse>>> getDevicesByProperty(
            @PathVariable Long propertyId
    ) {
        List<AdminControllableDeviceResponse> devices = controllableDeviceService.getDevicesByProperty(propertyId);
        return ResponseEntity.ok(ApiResponse.success(devices, "Property controllable devices retrieved successfully"));
    }

    @GetMapping("/api/admin/properties/{propertyId}/rooms/{roomId}/devices")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPER_ADMIN')")
    @Operation(summary = "List all controllable devices in a specific room")
    public ResponseEntity<ApiResponse<List<AdminControllableDeviceResponse>>> getDevicesByRoom(
            @PathVariable Long propertyId,
            @PathVariable Long roomId
    ) {
        List<AdminControllableDeviceResponse> devices = controllableDeviceService.getDevicesByRoom(propertyId, roomId);
        return ResponseEntity.ok(ApiResponse.success(devices, "Room controllable devices retrieved successfully"));
    }

    @GetMapping("/api/admin/properties/{propertyId}/devices/{deviceId}")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPER_ADMIN')")
    @Operation(summary = "Get controllable device details by ID")
    public ResponseEntity<ApiResponse<AdminControllableDeviceResponse>> getDeviceById(
            @PathVariable Long propertyId,
            @PathVariable Long deviceId
    ) {
        AdminControllableDeviceResponse device = controllableDeviceService.getDeviceById(propertyId, deviceId);
        return ResponseEntity.ok(ApiResponse.success(device, "Controllable device retrieved successfully"));
    }

    @PostMapping("/api/admin/properties/{propertyId}/devices")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPER_ADMIN')")
    @Operation(summary = "Configure new logical controllable device")
    public ResponseEntity<ApiResponse<AdminControllableDeviceResponse>> createDevice(
            @PathVariable Long propertyId,
            @Valid @RequestBody AdminControllableDeviceRequest request
    ) {
        String correlationId = "req-" + UUID.randomUUID().toString().substring(0, 8);
        AdminControllableDeviceResponse created = controllableDeviceService.createDevice(propertyId, request, correlationId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success(created, "Controllable device configured successfully"));
    }

    @PatchMapping("/api/admin/properties/{propertyId}/devices/{deviceId}")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPER_ADMIN')")
    @Operation(summary = "Update controllable device configuration")
    public ResponseEntity<ApiResponse<AdminControllableDeviceResponse>> updateDevice(
            @PathVariable Long propertyId,
            @PathVariable Long deviceId,
            @Valid @RequestBody AdminControllableDeviceRequest request
    ) {
        String correlationId = "req-" + UUID.randomUUID().toString().substring(0, 8);
        AdminControllableDeviceResponse updated = controllableDeviceService.updateDevice(propertyId, deviceId, request, correlationId);
        return ResponseEntity.ok(ApiResponse.success(updated, "Controllable device configuration updated successfully"));
    }

    @DeleteMapping("/api/admin/properties/{propertyId}/devices/{deviceId}")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPER_ADMIN')")
    @Operation(summary = "Deactivate/Remove controllable device")
    public ResponseEntity<ApiResponse<Void>> deleteDevice(
            @PathVariable Long propertyId,
            @PathVariable Long deviceId
    ) {
        String correlationId = "req-" + UUID.randomUUID().toString().substring(0, 8);
        controllableDeviceService.deleteDevice(propertyId, deviceId, correlationId);
        return ResponseEntity.ok(ApiResponse.success(null, "Controllable device removed successfully"));
    }
}
