package com.casahost.backend.guestaccess.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.guestaccess.dto.AccessAuthorizationResponse;
import com.casahost.backend.guestaccess.dto.PresentCredentialRequest;
import com.casahost.backend.guestaccess.entity.AccessCredentialType;
import com.casahost.backend.guestaccess.service.AccessCredentialPresentationService;
import com.casahost.backend.guestaccess.service.PresentCredentialCommand;
import com.casahost.backend.guestaccess.service.GuestAccessOwnerAuthorizationService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Locale;

/**
 * Authenticated dev/test adapter for G3 credential presentation. It is not a
 * terminal contract and is not registered in production profiles.
 */
@Profile({"dev", "test", "local"})
@ConditionalOnProperty(prefix = "casahost.guest-access.g3-harness", name = "enabled", havingValue = "true")
@RestController
@RequestMapping("/api/dev/g3/properties/{propertyId}/access")
@RequiredArgsConstructor
@Tag(name = "G3 Development Harness", description = "Non-production credential presentation acceptance endpoint")
@SecurityRequirement(name = "bearerAuth")
public class DevG3CredentialController extends BaseController {

    private final AccessCredentialPresentationService presentationService;
    private final GuestAccessOwnerAuthorizationService ownerAuthorizationService;

    @PostMapping("/present")
    @Operation(summary = "Present a PIN or QR credential in dev/test only")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Credential resolved and G2 authorization result returned"),
            @ApiResponse(responseCode = "400", description = "Malformed presentation request"),
            @ApiResponse(responseCode = "401", description = "Authentication required"),
            @ApiResponse(responseCode = "403", description = "Property access denied"),
            @ApiResponse(responseCode = "422", description = "Credential rejected")
    })
    public ResponseEntity<AccessAuthorizationResponse> present(
            @PathVariable Long propertyId,
            @Valid @RequestBody PresentCredentialRequest request) {
        Long userId = getCurrentUserId();
        ownerAuthorizationService.requireManagerProperty(userId, propertyId);
        AccessCredentialType type = parseType(request.getCredentialType());
        return ResponseEntity.ok(presentationService.present(new PresentCredentialCommand(
                propertyId,
                request.getAccessPointId(),
                type,
                request.getPublicIdentifier(),
                request.getPin(),
                request.getQrToken(),
                request.getAccessRequestId(),
                getCorrelationId(),
                userId)));
    }

    private AccessCredentialType parseType(String value) {
        try {
            return AccessCredentialType.valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (RuntimeException ex) {
            throw new com.casahost.backend.common.exception.CustomException(
                    "Credential presentation request is invalid",
                    org.springframework.http.HttpStatus.BAD_REQUEST, "INVALID_REQUEST");
        }
    }
}
