package com.casahost.backend.guestaccess.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.guestaccess.dto.AccessAttemptDetailResponse;
import com.casahost.backend.guestaccess.dto.AccessAttemptSummaryResponse;
import com.casahost.backend.guestaccess.entity.AccessDecision;
import com.casahost.backend.guestaccess.entity.AccessDenialReason;
import com.casahost.backend.guestaccess.service.OwnerAccessAttemptService;
import com.casahost.backend.common.exception.CustomException;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.http.ResponseEntity;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.Locale;

@RestController
@RequestMapping("/api/owner/properties/{propertyId}/access-attempts")
@RequiredArgsConstructor
@Tag(name = "Owner Access Attempt API", description = "Property-scoped authorization history")
@SecurityRequirement(name = "bearerAuth")
public class OwnerAccessAttemptController extends BaseController {

    private final OwnerAccessAttemptService service;

    @GetMapping
    @Operation(summary = "List access authorization attempts")
    public ResponseEntity<Page<AccessAttemptSummaryResponse>> list(
            @PathVariable Long propertyId,
            @RequestParam(required = false) String decision,
            @RequestParam(required = false) String denialReason,
            @RequestParam(required = false) Long guestId,
            @RequestParam(required = false) Long accessPointId,
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int limit) {
        return ResponseEntity.ok(service.list(getCurrentUserId(), propertyId, parseDecision(decision),
                parseDenialReason(denialReason),
                guestId, accessPointId, parseInstant(from, "from"), parseInstant(to, "to"), page, limit));
    }

    @GetMapping("/{attemptId}")
    @Operation(summary = "Get one access authorization attempt")
    public ResponseEntity<AccessAttemptDetailResponse> get(
            @PathVariable Long propertyId,
            @Parameter(description = "Property-scoped attempt id") @PathVariable Long attemptId) {
        return ResponseEntity.ok(service.get(getCurrentUserId(), propertyId, attemptId));
    }

    private AccessDecision parseDecision(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return AccessDecision.valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new CustomException("Unsupported access decision", HttpStatus.BAD_REQUEST,
                    "INVALID_ACCESS_ATTEMPT_DECISION");
        }
    }

    private AccessDenialReason parseDenialReason(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return AccessDenialReason.valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new CustomException("Unsupported access denial reason", HttpStatus.BAD_REQUEST,
                    "INVALID_ACCESS_ATTEMPT_DENIAL_REASON");
        }
    }

    private Instant parseInstant(String value, String field) {
        if (value == null || value.isBlank()) return null;
        try {
            return Instant.parse(value.trim());
        } catch (java.time.format.DateTimeParseException ex) {
            throw new CustomException("Invalid " + field + " timestamp", HttpStatus.BAD_REQUEST,
                    "INVALID_ACCESS_ATTEMPT_TIMESTAMP");
        }
    }
}
