package com.casahost.backend.users.controller;

import com.casahost.backend.common.security.AuthenticatedPrincipal;
import com.casahost.backend.users.dto.OwnerProfileResponse;
import com.casahost.backend.users.dto.OwnerProfileUpdateRequest;
import com.casahost.backend.users.service.OwnerProfileService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Canonical self-scoped Owner profile contract for Mobile and Owner Web. */
@RestController
@RequestMapping("/api/owner/profile")
@RequiredArgsConstructor
@Tag(name = "Owner Profile", description = "Principal-scoped Owner profile information")
public class OwnerProfileController {

    private final OwnerProfileService ownerProfileService;

    @GetMapping
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Get current Owner profile", description = "Returns only the authenticated Owner's profile")
    public ResponseEntity<OwnerProfileResponse> getProfile(
            @AuthenticationPrincipal AuthenticatedPrincipal principal
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ownerProfileService.getCurrentProfile(principal));
    }

    @PatchMapping
    @PreAuthorize("hasAnyRole('OWNER', 'VIP_OWNER')")
    @Operation(summary = "Update current Owner profile", description = "Updates only explicitly supported self-service profile fields")
    public ResponseEntity<OwnerProfileResponse> updateProfile(
            @Valid @RequestBody OwnerProfileUpdateRequest request,
            @AuthenticationPrincipal AuthenticatedPrincipal principal,
            HttpServletRequest httpRequest
    ) {
        OwnerProfileResponse response = ownerProfileService.updateCurrentProfile(
                principal,
                request,
                httpRequest.getRemoteAddr(),
                httpRequest.getHeader("User-Agent")
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(response);
    }
}
