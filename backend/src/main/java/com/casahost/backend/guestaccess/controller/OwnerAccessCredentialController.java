package com.casahost.backend.guestaccess.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.guestaccess.dto.AccessCredentialPinSecretResponse;
import com.casahost.backend.guestaccess.dto.AccessCredentialQrSecretResponse;
import com.casahost.backend.guestaccess.dto.AccessCredentialResponse;
import com.casahost.backend.guestaccess.dto.RevokeAccessCredentialRequest;
import com.casahost.backend.guestaccess.service.OwnerAccessCredentialService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Property-scoped Owner credential lifecycle API. Secrets are only returned on create/rotate. */
@RestController
@RequestMapping("/api/owner/properties/{propertyId}/access-passes/{passId}/credentials")
@RequiredArgsConstructor
@Tag(name = "Owner Access Credentials API", description = "PIN and QR credential management")
@SecurityRequirement(name = "bearerAuth")
public class OwnerAccessCredentialController extends BaseController {

    private final OwnerAccessCredentialService service;

    @PostMapping("/pin")
    @Operation(summary = "Create a server-generated PIN credential (returned once)")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Credential created; response is not cacheable"),
            @ApiResponse(responseCode = "409", description = "An active PIN already exists"),
            @ApiResponse(responseCode = "422", description = "Guest or pass is not eligible")
    })
    public ResponseEntity<AccessCredentialPinSecretResponse> createPin(@PathVariable Long propertyId,
                                                                         @PathVariable Long passId) {
        AccessCredentialPinSecretResponse response = service.createPin(
                getCurrentUserId(), propertyId, passId, getCorrelationId());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(response);
    }

    @PostMapping("/qr")
    @Operation(summary = "Create a server-generated QR credential (returned once)")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Credential created; response is not cacheable"),
            @ApiResponse(responseCode = "409", description = "An active QR credential already exists"),
            @ApiResponse(responseCode = "422", description = "Guest or pass is not eligible")
    })
    public ResponseEntity<AccessCredentialQrSecretResponse> createQr(@PathVariable Long propertyId,
                                                                       @PathVariable Long passId) {
        AccessCredentialQrSecretResponse response = service.createQr(
                getCurrentUserId(), propertyId, passId, getCorrelationId());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(response);
    }

    @GetMapping
    @Operation(summary = "List credential metadata for an access pass; secrets are never returned")
    @ApiResponse(responseCode = "200", description = "Property/pass-scoped credential metadata")
    public ResponseEntity<Page<AccessCredentialResponse>> list(@PathVariable Long propertyId,
                                                                @PathVariable Long passId,
                                                                @RequestParam(defaultValue = "0") int page,
                                                                @RequestParam(defaultValue = "20") int limit) {
        return ResponseEntity.ok(service.list(getCurrentUserId(), propertyId, passId, page, limit));
    }

    @PostMapping("/{credentialId}/revoke")
    @Operation(summary = "Revoke a credential without deleting its history")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Current credential state"),
            @ApiResponse(responseCode = "404", description = "Credential is not in this property/pass")
    })
    public ResponseEntity<AccessCredentialResponse> revoke(@PathVariable Long propertyId,
                                                            @PathVariable Long passId,
                                                            @PathVariable Long credentialId,
                                                            @Valid @RequestBody(required = false)
                                                            RevokeAccessCredentialRequest request) {
        String reason = request == null ? null : request.getReason();
        return ResponseEntity.ok(service.revoke(getCurrentUserId(), propertyId, passId, credentialId,
                reason, getCorrelationId()));
    }

    @PostMapping("/{credentialId}/rotate")
    @Operation(summary = "Rotate an active credential and return its replacement secret once")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Replacement secret; response is not cacheable"),
            @ApiResponse(responseCode = "409", description = "Credential is not active or a lifecycle conflict occurred"),
            @ApiResponse(responseCode = "422", description = "Guest or pass is not eligible")
    })
    public ResponseEntity<?> rotate(@PathVariable Long propertyId,
                                    @PathVariable Long passId,
                                    @PathVariable Long credentialId) {
        Object response = service.rotate(getCurrentUserId(), propertyId, passId, credentialId, getCorrelationId());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(response);
    }
}
