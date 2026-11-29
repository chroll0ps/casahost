package com.casahost.backend.guestaccess.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.guestaccess.dto.AccessPassDetailResponse;
import com.casahost.backend.guestaccess.dto.AccessPassSummaryResponse;
import com.casahost.backend.guestaccess.dto.CreateAccessPassRequest;
import com.casahost.backend.guestaccess.dto.RevokeAccessPassRequest;
import com.casahost.backend.guestaccess.dto.UpdateAccessPassRequest;
import com.casahost.backend.guestaccess.service.AccessPassService;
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
@RequestMapping("/api/owner/properties/{propertyId}/access-passes")
@RequiredArgsConstructor
@Tag(name = "Owner Access Passes API", description = "Property-scoped guest access grants")
@SecurityRequirement(name = "bearerAuth")
public class OwnerAccessPassController extends BaseController {

    private final AccessPassService accessPassService;

    @GetMapping
    @Operation(summary = "List access passes for an authorized property")
    public ResponseEntity<List<AccessPassSummaryResponse>> list(@PathVariable Long propertyId,
                                                                @RequestParam(defaultValue = "50") int limit) {
        return ResponseEntity.ok(accessPassService.list(getCurrentUserId(), propertyId, limit));
    }

    @GetMapping("/{passId}")
    @Operation(summary = "Get an access pass with its direct scopes")
    public ResponseEntity<AccessPassDetailResponse> get(@PathVariable Long propertyId, @PathVariable Long passId) {
        return ResponseEntity.ok(accessPassService.get(getCurrentUserId(), propertyId, passId));
    }

    @PostMapping
    @Operation(summary = "Create a valid access pass")
    public ResponseEntity<AccessPassDetailResponse> create(@PathVariable Long propertyId,
                                                            @Valid @RequestBody CreateAccessPassRequest request) {
        AccessPassDetailResponse created = accessPassService.create(getCurrentUserId(), propertyId, request);
        return ResponseEntity.created(URI.create("/api/owner/properties/" + propertyId + "/access-passes/" + created.getId()))
                .body(created);
    }

    @PutMapping("/{passId}")
    @Operation(summary = "Update an unrevoked access pass")
    public ResponseEntity<AccessPassDetailResponse> update(@PathVariable Long propertyId,
                                                            @PathVariable Long passId,
                                                            @Valid @RequestBody UpdateAccessPassRequest request) {
        return ResponseEntity.ok(accessPassService.update(getCurrentUserId(), propertyId, passId, request));
    }

    @PostMapping("/{passId}/revoke")
    @Operation(summary = "Revoke an access pass")
    public ResponseEntity<AccessPassDetailResponse> revoke(@PathVariable Long propertyId,
                                                            @PathVariable Long passId,
                                                            @Valid @RequestBody(required = false) RevokeAccessPassRequest request) {
        return ResponseEntity.ok(accessPassService.revoke(getCurrentUserId(), propertyId, passId, request));
    }
}
