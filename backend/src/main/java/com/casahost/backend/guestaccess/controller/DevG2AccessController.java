package com.casahost.backend.guestaccess.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.guestaccess.dto.AccessAuthorizationResponse;
import com.casahost.backend.guestaccess.dto.AuthorizeAccessRequest;
import com.casahost.backend.guestaccess.service.AccessAuthorizationResult;
import com.casahost.backend.guestaccess.service.AccessAuthorizationService;
import com.casahost.backend.guestaccess.service.AuthorizeAccessCommand;
import com.casahost.backend.guestaccess.service.GuestAccessOwnerAuthorizationService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Temporary authenticated harness for exercising G2 before credentials and
 * terminal authentication exist. It is not registered outside dev/test and
 * still requires the explicit feature flag.
 */
@Profile({"dev", "test", "local"})
@org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(
        prefix = "casahost.guest-access.g2-harness", name = "enabled", havingValue = "true")
@RestController
@RequestMapping("/api/dev/g2/properties/{propertyId}/access")
@RequiredArgsConstructor
@Tag(name = "G2 Development Harness", description = "Non-production authorization acceptance endpoint")
@SecurityRequirement(name = "bearerAuth")
public class DevG2AccessController extends BaseController {

    private final AccessAuthorizationService authorizationService;
    private final GuestAccessOwnerAuthorizationService ownerAuthorizationService;

    @PostMapping("/authorize")
    @Operation(summary = "Evaluate one access request in dev/test only")
    public ResponseEntity<AccessAuthorizationResponse> authorize(
            @PathVariable Long propertyId,
            @Valid @RequestBody AuthorizeAccessRequest request) {
        Long userId = getCurrentUserId();
        ownerAuthorizationService.requireManagerProperty(userId, propertyId);
        AccessAuthorizationResult result = authorizationService.authorize(
                new AuthorizeAccessCommand(propertyId, request.getAccessPointId(), request.getAccessPassId(),
                        request.getAccessRequestId(), getCorrelationId(), userId));
        return ResponseEntity.ok(AccessAuthorizationResponse.from(result.attempt(), result.replayed()));
    }
}
