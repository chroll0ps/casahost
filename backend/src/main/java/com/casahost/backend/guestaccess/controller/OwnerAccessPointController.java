package com.casahost.backend.guestaccess.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.guestaccess.dto.AccessPointDetailResponse;
import com.casahost.backend.guestaccess.dto.AccessPointSummaryResponse;
import com.casahost.backend.guestaccess.dto.CreateAccessPointRequest;
import com.casahost.backend.guestaccess.dto.UpdateAccessPointRequest;
import com.casahost.backend.guestaccess.service.AccessPointService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.util.List;

@RestController
@RequestMapping("/api/owner/properties/{propertyId}/access-points")
@RequiredArgsConstructor
@Tag(name = "Owner Access Points API", description = "Property-scoped logical access resources")
@SecurityRequirement(name = "bearerAuth")
public class OwnerAccessPointController extends BaseController {

    private final AccessPointService accessPointService;

    @GetMapping
    @Operation(summary = "List access points for an authorized property")
    public ResponseEntity<List<AccessPointSummaryResponse>> list(@PathVariable Long propertyId,
                                                                  @RequestParam(required = false) Boolean active,
                                                                  @RequestParam(defaultValue = "50") int limit) {
        return ResponseEntity.ok(accessPointService.list(getCurrentUserId(), propertyId, active, limit));
    }

    @GetMapping("/{accessPointId}")
    @Operation(summary = "Get an access point")
    public ResponseEntity<AccessPointDetailResponse> get(@PathVariable Long propertyId,
                                                          @PathVariable Long accessPointId) {
        return ResponseEntity.ok(accessPointService.get(getCurrentUserId(), propertyId, accessPointId));
    }

    @PostMapping
    @Operation(summary = "Create a logical door access point")
    public ResponseEntity<AccessPointDetailResponse> create(@PathVariable Long propertyId,
                                                             @Valid @RequestBody CreateAccessPointRequest request) {
        AccessPointDetailResponse created = accessPointService.create(getCurrentUserId(), propertyId, request);
        return ResponseEntity.created(URI.create("/api/owner/properties/" + propertyId + "/access-points/" + created.getId()))
                .body(created);
    }

    @PutMapping("/{accessPointId}")
    @Operation(summary = "Update an access point")
    public ResponseEntity<AccessPointDetailResponse> update(@PathVariable Long propertyId,
                                                             @PathVariable Long accessPointId,
                                                             @Valid @RequestBody UpdateAccessPointRequest request) {
        return ResponseEntity.ok(accessPointService.update(getCurrentUserId(), propertyId, accessPointId, request));
    }

    @PostMapping("/{accessPointId}/deactivate")
    @Operation(summary = "Deactivate an access point")
    public ResponseEntity<AccessPointDetailResponse> deactivate(@PathVariable Long propertyId,
                                                                 @PathVariable Long accessPointId) {
        return ResponseEntity.ok(accessPointService.setActive(getCurrentUserId(), propertyId, accessPointId, false));
    }

    @PostMapping("/{accessPointId}/activate")
    @Operation(summary = "Activate an access point")
    public ResponseEntity<AccessPointDetailResponse> activate(@PathVariable Long propertyId,
                                                               @PathVariable Long accessPointId) {
        return ResponseEntity.ok(accessPointService.setActive(getCurrentUserId(), propertyId, accessPointId, true));
    }
}
