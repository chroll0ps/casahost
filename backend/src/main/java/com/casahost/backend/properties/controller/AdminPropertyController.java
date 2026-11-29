package com.casahost.backend.properties.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.properties.dto.*;
import com.casahost.backend.properties.service.PropertyService;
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
@RequestMapping("/api/admin/properties")
@RequiredArgsConstructor
@PreAuthorize("hasRole('SUPER_ADMIN') or hasRole('ADMIN')")
@Tag(name = "Admin Properties API", description = "Administrative operations for Property management and Owner PropertyMembership assignments")
@SecurityRequirement(name = "bearerAuth")
public class AdminPropertyController extends BaseController {

    private final PropertyService propertyService;

    @GetMapping
    @Operation(summary = "List all properties for Admin", description = "Optionally filter properties by target tenantId")
    public ResponseEntity<List<AdminPropertyResponse>> getAllProperties(@RequestParam(required = false) String tenantId) {
        return ResponseEntity.ok(propertyService.getAllPropertiesForAdmin(tenantId));
    }

    @GetMapping("/portfolio")
    @Operation(summary = "Get complete portfolio snapshot for Admin")
    public ResponseEntity<AdminPortfolioResponse> getPortfolio() {
        return ResponseEntity.ok(propertyService.getPortfolioForAdmin());
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get property details for Admin")
    public ResponseEntity<AdminPropertyResponse> getPropertyById(@PathVariable Long id) {
        return ResponseEntity.ok(propertyService.getPropertyByIdForAdmin(id));
    }

    @PostMapping
    @Operation(summary = "Create a new property for target tenant")
    public ResponseEntity<AdminPropertyResponse> createProperty(@Valid @RequestBody AdminPropertyRequest request) {
        AdminPropertyResponse response = propertyService.createProperty(request, getCorrelationId());
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PatchMapping("/{id}")
    @Operation(summary = "Update property details or status")
    public ResponseEntity<AdminPropertyResponse> updateProperty(@PathVariable Long id, @Valid @RequestBody AdminPropertyRequest request) {
        return ResponseEntity.ok(propertyService.updateProperty(id, request, getCorrelationId()));
    }

    @GetMapping("/{id}/activation-readiness")
    @Operation(summary = "Get authoritative activation readiness evaluation for property")
    public ResponseEntity<ActivationReadinessResponse> getActivationReadiness(@PathVariable Long id) {
        return ResponseEntity.ok(propertyService.getActivationReadiness(id));
    }

    @PostMapping("/{id}/activate")
    @Operation(summary = "Activate property after verifying configuration readiness")
    public ResponseEntity<AdminPropertyResponse> activateProperty(@PathVariable Long id) {
        return ResponseEntity.ok(propertyService.activateProperty(id, getCorrelationId()));
    }

    @PostMapping("/{id}/archive")
    @Operation(summary = "Archive property", description = "Sets property status to INACTIVE while retaining all hardware, rooms, and history")
    public ResponseEntity<AdminPropertyResponse> archiveProperty(@PathVariable Long id) {
        return ResponseEntity.ok(propertyService.archiveProperty(id, getCorrelationId()));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Delete property", description = "Deletes property if no active hardware controllers/devices reference it")
    public ResponseEntity<Void> deleteProperty(@PathVariable Long id) {
        propertyService.deleteProperty(id, getCorrelationId());
        return ResponseEntity.noContent().build();
    }

    // ==========================================
    // PROPERTY MEMBERSHIPS
    // ==========================================

    @GetMapping("/{propertyId}/memberships")
    @Operation(summary = "List memberships for property")
    public ResponseEntity<List<PropertyMembershipResponse>> getPropertyMemberships(@PathVariable Long propertyId) {
        return ResponseEntity.ok(propertyService.getPropertyMemberships(propertyId));
    }

    @PostMapping("/{propertyId}/memberships")
    @Operation(summary = "Assign Owner membership to property", description = "Creates or updates PropertyMembership for a provisioned user")
    public ResponseEntity<PropertyMembershipResponse> addPropertyMembership(
            @PathVariable Long propertyId,
            @Valid @RequestBody PropertyMembershipRequest request
    ) {
        PropertyMembershipResponse response = propertyService.addPropertyMembership(propertyId, request, getCorrelationId());
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @DeleteMapping("/{propertyId}/memberships/{membershipId}")
    @Operation(summary = "Revoke property membership", description = "Soft-revokes membership (status=REVOKED) to preserve historical audit trail")
    public ResponseEntity<Void> revokePropertyMembership(
            @PathVariable Long propertyId,
            @PathVariable Long membershipId
    ) {
        propertyService.revokePropertyMembership(propertyId, membershipId, getCorrelationId());
        return ResponseEntity.noContent().build();
    }
}
