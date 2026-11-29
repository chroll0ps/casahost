package com.casahost.backend.guestaccess.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.guestaccess.dto.CreateGuestRequest;
import com.casahost.backend.guestaccess.dto.GuestDetailResponse;
import com.casahost.backend.guestaccess.dto.GuestSummaryResponse;
import com.casahost.backend.guestaccess.dto.UpdateGuestRequest;
import com.casahost.backend.guestaccess.entity.GuestStatus;
import com.casahost.backend.guestaccess.service.GuestService;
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
@RequestMapping("/api/owner/properties/{propertyId}/guests")
@RequiredArgsConstructor
@Tag(name = "Owner Guests API", description = "Property-scoped guest management")
@SecurityRequirement(name = "bearerAuth")
public class OwnerGuestController extends BaseController {

    private final GuestService guestService;

    @GetMapping
    @Operation(summary = "List guests for an authorized property")
    public ResponseEntity<List<GuestSummaryResponse>> list(@PathVariable Long propertyId,
                                                            @RequestParam(required = false) GuestStatus status,
                                                            @RequestParam(defaultValue = "50") int limit) {
        return ResponseEntity.ok(guestService.list(getCurrentUserId(), propertyId, status, limit));
    }

    @GetMapping("/{guestId}")
    @Operation(summary = "Get an authorized guest")
    public ResponseEntity<GuestDetailResponse> get(@PathVariable Long propertyId, @PathVariable Long guestId) {
        return ResponseEntity.ok(guestService.get(getCurrentUserId(), propertyId, guestId));
    }

    @PostMapping
    @Operation(summary = "Create a property-scoped guest")
    public ResponseEntity<GuestDetailResponse> create(@PathVariable Long propertyId,
                                                       @Valid @RequestBody CreateGuestRequest request) {
        GuestDetailResponse created = guestService.create(getCurrentUserId(), propertyId, request);
        return ResponseEntity.created(URI.create("/api/owner/properties/" + propertyId + "/guests/" + created.getId()))
                .body(created);
    }

    @PutMapping("/{guestId}")
    @Operation(summary = "Update an active guest")
    public ResponseEntity<GuestDetailResponse> update(@PathVariable Long propertyId,
                                                       @PathVariable Long guestId,
                                                       @Valid @RequestBody UpdateGuestRequest request) {
        return ResponseEntity.ok(guestService.update(getCurrentUserId(), propertyId, guestId, request));
    }

    @PostMapping("/{guestId}/archive")
    @Operation(summary = "Archive a guest and revoke its active passes")
    public ResponseEntity<GuestDetailResponse> archive(@PathVariable Long propertyId, @PathVariable Long guestId) {
        return ResponseEntity.ok(guestService.archive(getCurrentUserId(), propertyId, guestId));
    }
}
