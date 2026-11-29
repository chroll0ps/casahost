package com.casahost.backend.devices.controller;

import com.casahost.backend.common.response.ApiResponse;
import com.casahost.backend.devices.dto.DeviceRequest;
import com.casahost.backend.devices.dto.DeviceResponse;
import com.casahost.backend.devices.service.DeviceService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/devices")
@RequiredArgsConstructor
@Tag(name = "Connected Devices", description = "Endpoints for managing smart home devices and sending control signals")
public class DeviceController {

    private final DeviceService deviceService;

    @GetMapping
    @Operation(summary = "List all devices")
    public ResponseEntity<ApiResponse<List<DeviceResponse>>> getAllDevices() {
        List<DeviceResponse> devices = deviceService.getAllDevices();
        return ResponseEntity.ok(ApiResponse.success(devices, "Devices retrieved successfully"));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get device details by ID")
    public ResponseEntity<ApiResponse<DeviceResponse>> getDeviceById(@PathVariable Long id) {
        DeviceResponse device = deviceService.getDeviceById(id);
        return ResponseEntity.ok(ApiResponse.success(device, "Device retrieved successfully"));
    }

    @GetMapping("/housing/{housingId}")
    @Operation(summary = "List all devices in a specific housing")
    public ResponseEntity<ApiResponse<List<DeviceResponse>>> getDevicesByHousingId(@PathVariable Long housingId) {
        List<DeviceResponse> devices = deviceService.getDevicesByHousingId(housingId);
        return ResponseEntity.ok(ApiResponse.success(devices, "Housing devices retrieved successfully"));
    }

    @GetMapping("/room/{roomId}")
    @Operation(summary = "List all devices in a specific room")
    public ResponseEntity<ApiResponse<List<DeviceResponse>>> getDevicesByRoomId(@PathVariable Long roomId) {
        List<DeviceResponse> devices = deviceService.getDevicesByRoomId(roomId);
        return ResponseEntity.ok(ApiResponse.success(devices, "Room devices retrieved successfully"));
    }

    @PostMapping
    @Operation(summary = "Add/register a new device to a housing")
    public ResponseEntity<ApiResponse<DeviceResponse>> createDevice(@Valid @RequestBody DeviceRequest request) {
        DeviceResponse device = deviceService.createDevice(request);
        return ResponseEntity.ok(ApiResponse.success(device, "Device registered successfully"));
    }

    @PutMapping("/{id}")
    @Operation(summary = "Update device details")
    public ResponseEntity<ApiResponse<DeviceResponse>> updateDevice(@PathVariable Long id, @Valid @RequestBody DeviceRequest request) {
        DeviceResponse device = deviceService.updateDevice(id, request);
        return ResponseEntity.ok(ApiResponse.success(device, "Device updated successfully"));
    }

    @PostMapping("/{id}/command")
    @Operation(summary = "Send a control command to a device (e.g. ON, OFF, LOCK, UNLOCK)")
    public ResponseEntity<ApiResponse<DeviceResponse>> executeCommand(@PathVariable Long id, @RequestParam String command) {
        DeviceResponse device = deviceService.executeCommand(id, command);
        return ResponseEntity.ok(ApiResponse.success(device, "Command executed successfully"));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Delete/remove a device")
    public ResponseEntity<ApiResponse<Void>> deleteDevice(@PathVariable Long id) {
        deviceService.deleteDevice(id);
        return ResponseEntity.ok(ApiResponse.success(null, "Device deleted successfully"));
    }
}
