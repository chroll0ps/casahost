package com.casahost.backend.events.controller;

import com.casahost.backend.common.response.ApiResponse;
import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.events.entity.Event;
import com.casahost.backend.events.service.EventService;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/events")
@RequiredArgsConstructor
@Tag(name = "System Events", description = "Endpoints for viewing historical logins, commands, and device updates")
public class EventController extends BaseController {

    private final EventService eventService;
    private final OwnerPropertyAccessService ownerPropertyAccessService;

    @GetMapping
    @PreAuthorize("hasAnyRole('SUPER_ADMIN','OPERATIONS_ADMIN','TECHNICAL_ADMIN','ADMIN')")
    @Operation(summary = "Get list of all system events")
    public ResponseEntity<ApiResponse<List<Event>>> getAllEvents() {
        List<Event> events = eventService.getAllEvents();
        return ResponseEntity.ok(ApiResponse.success(events, "Events retrieved successfully"));
    }

    @GetMapping("/housing/{housingId}")
    @Operation(summary = "Get list of events for a specific housing")
    public ResponseEntity<ApiResponse<List<Event>>> getEventsByHousingId(@PathVariable Long housingId) {
        authorizeHousingRead(housingId);
        List<Event> events = eventService.getEventsByHousingId(housingId);
        return ResponseEntity.ok(ApiResponse.success(events, "Housing events retrieved successfully"));
    }

    @GetMapping("/housing/{housingId}/recent")
    @Operation(summary = "Get list of recent 10 events for a specific housing")
    public ResponseEntity<ApiResponse<List<Event>>> getRecentEventsByHousingId(@PathVariable Long housingId) {
        authorizeHousingRead(housingId);
        List<Event> events = eventService.getRecentEventsByHousingId(housingId);
        return ResponseEntity.ok(ApiResponse.success(events, "Recent housing events retrieved successfully"));
    }

    /**
     * Legacy property-event reads are still consumed by the Owner Dashboard.
     * Owners must be scoped through the canonical property authorization
     * service; administrative platform roles retain their existing internal
     * cross-property read capability.
     */
    private void authorizeHousingRead(Long housingId) {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        boolean administrative = authentication != null && authentication.getAuthorities().stream()
                .map(authority -> authority.getAuthority())
                .anyMatch(authority -> switch (authority) {
                    case "ROLE_SUPER_ADMIN", "ROLE_OPERATIONS_ADMIN", "ROLE_TECHNICAL_ADMIN", "ROLE_ADMIN" -> true;
                    default -> false;
                });
        if (!administrative) {
            ownerPropertyAccessService.getAuthorizedPropertyForOwner(getCurrentUserId(), housingId);
        }
    }
}
