package com.casahost.backend.devices.controller;

import com.casahost.backend.common.response.ApiResponse;
import com.casahost.backend.devices.dto.AdminControllerNodeRequest;
import com.casahost.backend.devices.dto.AdminControllerNodeResponse;
import com.casahost.backend.devices.service.ControllerNodeService;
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
@RequestMapping("/api/admin/properties/{propertyId}")
@RequiredArgsConstructor
@Tag(name = "Admin Controller Nodes", description = "Endpoints for managing CASAHOST infrastructure hardware controller nodes")
public class AdminControllerNodeController {

    private final ControllerNodeService controllerNodeService;

    @GetMapping("/controller-nodes")
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','ADMIN','OPERATIONS_ADMIN','TECHNICAL_ADMIN')")
    @Operation(summary = "List all controller nodes in a property")
    public ResponseEntity<ApiResponse<List<AdminControllerNodeResponse>>> getControllerNodesByProperty(
            @PathVariable Long propertyId
    ) {
        List<AdminControllerNodeResponse> nodes = controllerNodeService.getControllerNodesByProperty(propertyId);
        return ResponseEntity.ok(ApiResponse.success(nodes, "Property controller nodes retrieved successfully"));
    }

    @GetMapping("/controller-nodes/{id}")
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','ADMIN','OPERATIONS_ADMIN','TECHNICAL_ADMIN')")
    @Operation(summary = "Get controller node details by ID")
    public ResponseEntity<ApiResponse<AdminControllerNodeResponse>> getControllerNodeById(
            @PathVariable Long propertyId,
            @PathVariable Long id
    ) {
        AdminControllerNodeResponse node = controllerNodeService.getControllerNodeById(propertyId, id);
        return ResponseEntity.ok(ApiResponse.success(node, "Controller node retrieved successfully"));
    }

    @PostMapping("/controller-nodes")
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','ADMIN','OPERATIONS_ADMIN','TECHNICAL_ADMIN')")
    @Operation(summary = "Configure new infrastructure controller node")
    public ResponseEntity<ApiResponse<AdminControllerNodeResponse>> createControllerNode(
            @PathVariable Long propertyId,
            @Valid @RequestBody AdminControllerNodeRequest request
    ) {
        String correlationId = "req-" + UUID.randomUUID().toString().substring(0, 8);
        AdminControllerNodeResponse created = controllerNodeService.createControllerNode(propertyId, request, correlationId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success(created, "Controller node configured successfully"));
    }

    @PatchMapping("/controller-nodes/{id}")
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','ADMIN','OPERATIONS_ADMIN','TECHNICAL_ADMIN')")
    @Operation(summary = "Update controller node configuration")
    public ResponseEntity<ApiResponse<AdminControllerNodeResponse>> updateControllerNode(
            @PathVariable Long propertyId,
            @PathVariable Long id,
            @Valid @RequestBody AdminControllerNodeRequest request
    ) {
        String correlationId = "req-" + UUID.randomUUID().toString().substring(0, 8);
        AdminControllerNodeResponse updated = controllerNodeService.updateControllerNode(propertyId, id, request, correlationId);
        return ResponseEntity.ok(ApiResponse.success(updated, "Controller node configuration updated successfully"));
    }

    @DeleteMapping("/controller-nodes/{id}")
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','ADMIN','OPERATIONS_ADMIN','TECHNICAL_ADMIN')")
    @Operation(summary = "Deactivate controller node")
    public ResponseEntity<ApiResponse<Void>> deleteControllerNode(
            @PathVariable Long propertyId,
            @PathVariable Long id
    ) {
        String correlationId = "req-" + UUID.randomUUID().toString().substring(0, 8);
        controllerNodeService.deleteControllerNode(propertyId, id, correlationId);
        return ResponseEntity.ok(ApiResponse.success(null, "Controller node removed successfully"));
    }
}
