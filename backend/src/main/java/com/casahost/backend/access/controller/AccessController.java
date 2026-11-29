package com.casahost.backend.access.controller;

import com.casahost.backend.access.dto.AccessRequest;
import com.casahost.backend.access.dto.AccessResponse;
import com.casahost.backend.access.service.AccessService;
import com.casahost.backend.common.response.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/accesses")
@RequiredArgsConstructor
@Tag(name = "Accesses Management", description = "Endpoints for managing home entry access rights")
public class AccessController {

    private final AccessService accessService;

    @GetMapping
    @Operation(summary = "List all accesses")
    public ResponseEntity<ApiResponse<List<AccessResponse>>> getAllAccesses() {
        List<AccessResponse> accesses = accessService.getAllAccesses();
        return ResponseEntity.ok(ApiResponse.success(accesses, "Accesses retrieved successfully"));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get access details by ID")
    public ResponseEntity<ApiResponse<AccessResponse>> getAccessById(@PathVariable Long id) {
        AccessResponse access = accessService.getAccessById(id);
        return ResponseEntity.ok(ApiResponse.success(access, "Access retrieved successfully"));
    }

    @GetMapping("/housing/{housingId}")
    @Operation(summary = "List accesses for a specific housing")
    public ResponseEntity<ApiResponse<List<AccessResponse>>> getAccessesByHousingId(@PathVariable Long housingId) {
        List<AccessResponse> accesses = accessService.getAccessesByHousingId(housingId);
        return ResponseEntity.ok(ApiResponse.success(accesses, "Housings accesses retrieved successfully"));
    }

    @GetMapping("/user/{userId}")
    @Operation(summary = "List accesses for a specific user")
    public ResponseEntity<ApiResponse<List<AccessResponse>>> getAccessesByUserId(@PathVariable Long userId) {
        List<AccessResponse> accesses = accessService.getAccessesByUserId(userId);
        return ResponseEntity.ok(ApiResponse.success(accesses, "User accesses retrieved successfully"));
    }

    @PostMapping
    @Operation(summary = "Create/grant a new entry access")
    public ResponseEntity<ApiResponse<AccessResponse>> createAccess(@Valid @RequestBody AccessRequest request) {
        AccessResponse access = accessService.createAccess(request);
        return ResponseEntity.ok(ApiResponse.success(access, "Access granted successfully"));
    }

    @PutMapping("/{id}")
    @Operation(summary = "Update access details")
    public ResponseEntity<ApiResponse<AccessResponse>> updateAccess(@PathVariable Long id, @Valid @RequestBody AccessRequest request) {
        AccessResponse access = accessService.updateAccess(id, request);
        return ResponseEntity.ok(ApiResponse.success(access, "Access updated successfully"));
    }

    @PutMapping("/{id}/activate")
    @Operation(summary = "Activate an entry access")
    public ResponseEntity<ApiResponse<AccessResponse>> activateAccess(@PathVariable Long id) {
        AccessResponse access = accessService.activateAccess(id);
        return ResponseEntity.ok(ApiResponse.success(access, "Access activated successfully"));
    }

    @PutMapping("/{id}/disable")
    @Operation(summary = "Deactivate/disable an entry access")
    public ResponseEntity<ApiResponse<AccessResponse>> disableAccess(@PathVariable Long id) {
        AccessResponse access = accessService.disableAccess(id);
        return ResponseEntity.ok(ApiResponse.success(access, "Access disabled successfully"));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Delete/revoke an entry access")
    public ResponseEntity<ApiResponse<Void>> deleteAccess(@PathVariable Long id) {
        accessService.deleteAccess(id);
        return ResponseEntity.ok(ApiResponse.success(null, "Access revoked successfully"));
    }
}
