package com.casahost.backend.devices.controller;

import com.casahost.backend.common.response.ApiResponse;
import com.casahost.backend.devices.dto.HardwareAssetStatusRequest;
import com.casahost.backend.devices.dto.HardwareAssetPageResponse;
import com.casahost.backend.devices.dto.HardwareAssetRequest;
import com.casahost.backend.devices.dto.HardwareAssetResponse;
import com.casahost.backend.devices.entity.HardwareAssetStatus;
import com.casahost.backend.devices.entity.HardwareAssetType;
import com.casahost.backend.devices.service.HardwareAssetService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/admin/hardware-assets")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('SUPER_ADMIN','ADMIN','OPERATIONS_ADMIN','TECHNICAL_ADMIN')")
public class AdminHardwareAssetController {
    private final HardwareAssetService service;

    @GetMapping
    public ResponseEntity<ApiResponse<HardwareAssetPageResponse>> list(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) HardwareAssetType hardwareType,
            @RequestParam(required = false) HardwareAssetStatus status,
            @RequestParam(required = false) Long propertyId,
            @PageableDefault(size = 8, sort = "updatedAt") Pageable pageable) {
        return ResponseEntity.ok(ApiResponse.success(service.search(search, hardwareType, status, propertyId, pageable), "Hardware assets retrieved successfully"));
    }

    @GetMapping("/{id}")
    public ResponseEntity<ApiResponse<HardwareAssetResponse>> detail(@PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.success(service.get(id), "Hardware asset retrieved successfully"));
    }

    @GetMapping("/available")
    public ResponseEntity<ApiResponse<List<HardwareAssetResponse>>> available(@RequestParam HardwareAssetType controllerType) {
        return ResponseEntity.ok(ApiResponse.success(service.available(controllerType), "Available hardware assets retrieved successfully"));
    }

    @PostMapping
    public ResponseEntity<ApiResponse<HardwareAssetResponse>> create(@Valid @RequestBody HardwareAssetRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(ApiResponse.success(service.create(request, correlation()), "Hardware asset created successfully"));
    }

    @PutMapping("/{id}")
    public ResponseEntity<ApiResponse<HardwareAssetResponse>> update(@PathVariable Long id, @Valid @RequestBody HardwareAssetRequest request) {
        return ResponseEntity.ok(ApiResponse.success(service.update(id, request, correlation()), "Hardware asset updated successfully"));
    }

    @PatchMapping("/{id}/status")
    public ResponseEntity<ApiResponse<HardwareAssetResponse>> transition(@PathVariable Long id, @RequestBody HardwareAssetStatusRequest request) {
        return ResponseEntity.ok(ApiResponse.success(service.transition(id, request.status(), correlation()), "Hardware asset lifecycle updated successfully"));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<ApiResponse<Void>> delete(@PathVariable Long id) {
        service.delete(id, correlation());
        return ResponseEntity.ok(ApiResponse.success(null, "Hardware asset deleted successfully"));
    }

    private String correlation() { return "req-" + UUID.randomUUID().toString().substring(0, 8); }
}

