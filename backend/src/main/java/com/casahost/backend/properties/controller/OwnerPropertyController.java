package com.casahost.backend.properties.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.properties.dto.OwnerPropertyResponse;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.properties.service.PropertyService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/owner/properties")
@RequiredArgsConstructor
@Tag(name = "Owner Properties API", description = "Server-authorized Property access endpoints for CASAHOST Owner Web")
@SecurityRequirement(name = "bearerAuth")
public class OwnerPropertyController extends BaseController {

    private final OwnerPropertyAccessService ownerPropertyAccessService;
    private final PropertyService propertyService;

    @GetMapping
    @Operation(summary = "Get authorized properties for current Owner", description = "Derives user identity from session; returns only ACTIVE properties with eligible PropertyMembership")
    public ResponseEntity<List<OwnerPropertyResponse>> getOwnerProperties() {
        Long userId = getCurrentUserId();
        List<Property> properties = ownerPropertyAccessService.getAuthorizedPropertiesForOwner(userId);
        List<OwnerPropertyResponse> response = properties.stream()
                .map(propertyService::toOwnerResponse)
                .collect(Collectors.toList());
        return ResponseEntity.ok(response);
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get authorized property detail for current Owner", description = "Returns property detail if authorized; 404 safe error if unauthorized or INACTIVE")
    public ResponseEntity<OwnerPropertyResponse> getOwnerPropertyById(@PathVariable Long id) {
        Long userId = getCurrentUserId();
        Property property = ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, id);
        return ResponseEntity.ok(propertyService.toOwnerResponse(property));
    }
}
