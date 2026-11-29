package com.casahost.backend.activity.controller;

import com.casahost.backend.activity.dto.OwnerActivityDetailResponse;
import com.casahost.backend.activity.dto.OwnerActivityPageResponse;
import com.casahost.backend.activity.service.OwnerActivityService;
import com.casahost.backend.common.controller.BaseController;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Secure Owner Activity list/detail endpoints. */
@RestController
@RequestMapping("/api/owner/properties/{propertyId}/activity")
@RequiredArgsConstructor
@Tag(name = "Owner Activity API", description = "Property-scoped unified execution history")
@SecurityRequirement(name = "bearerAuth")
public class OwnerActivityController extends BaseController {

    private final OwnerActivityService ownerActivityService;

    @GetMapping
    @Operation(summary = "List property activity")
    public ResponseEntity<OwnerActivityPageResponse> list(@PathVariable Long propertyId,
                                                          @RequestParam(defaultValue = "ALL") String category,
                                                          @RequestParam(defaultValue = "20") int limit,
                                                          @RequestParam(required = false) String cursor) {
        return ResponseEntity.ok(ownerActivityService.list(getCurrentUserId(), propertyId, category, limit, cursor));
    }

    @GetMapping("/{activityKey}")
    @Operation(summary = "Get property activity details")
    public ResponseEntity<OwnerActivityDetailResponse> get(@PathVariable Long propertyId,
                                                            @PathVariable String activityKey) {
        return ResponseEntity.ok(ownerActivityService.get(getCurrentUserId(), propertyId, activityKey));
    }
}
