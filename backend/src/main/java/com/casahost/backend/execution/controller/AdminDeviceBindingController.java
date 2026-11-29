package com.casahost.backend.execution.controller;

import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.execution.entity.BindingType;
import com.casahost.backend.execution.entity.DeviceControllerBinding;
import com.casahost.backend.execution.repository.DeviceControllerBindingRepository;
import com.casahost.backend.execution.service.ControllerConfigService;
import com.casahost.backend.execution.service.DeviceExecutionService;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/admin/devices")
@RequiredArgsConstructor
public class AdminDeviceBindingController {

    private final DeviceControllerBindingRepository deviceControllerBindingRepository;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final ControllerConfigService controllerConfigService;
    private final DeviceExecutionService deviceExecutionService;

    @Data
    public static class BindingRequest {
        private String bindingType;
        private String bindingConfig;
    }

    @GetMapping("/{deviceId}/binding")
    public ResponseEntity<?> getBinding(@PathVariable Long deviceId) {
        DeviceControllerBinding binding = deviceControllerBindingRepository.findByControllableDeviceId(deviceId)
                .orElse(null);
        if (binding == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(binding);
    }

    @PutMapping("/{deviceId}/binding")
    public ResponseEntity<?> saveBinding(@PathVariable Long deviceId, @RequestBody BindingRequest request) {
        ControllableDevice device = controllableDeviceRepository.findById(deviceId)
                .orElseThrow(() -> new IllegalArgumentException("Device not found: " + deviceId));

        DeviceControllerBinding binding = deviceControllerBindingRepository.findByControllableDeviceId(deviceId)
                .orElseGet(() -> DeviceControllerBinding.builder()
                        .controllableDeviceId(deviceId)
                        .build());

        binding.setBindingType(BindingType.valueOf(request.getBindingType().toUpperCase()));
        binding.setBindingConfig(request.getBindingConfig() != null ? request.getBindingConfig() : "{}");
        deviceControllerBindingRepository.save(binding);

        // Safety Invariant: If device was previously bound, reset confirmed state on re-bind
        deviceExecutionService.resetDeviceConfirmedStateOnRebind(deviceId);

        // Trigger dynamic configuration reconciliation if assigned to a ControllerNode
        if (device.getControllerNodeId() != null) {
            controllerConfigService.reconcileAndPublishConfig(device.getControllerNodeId());
        }

        return ResponseEntity.ok(binding);
    }
}
