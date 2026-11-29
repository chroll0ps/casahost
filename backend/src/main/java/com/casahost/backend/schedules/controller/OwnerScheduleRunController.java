package com.casahost.backend.schedules.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.schedules.dto.ScheduleRunResponse;
import com.casahost.backend.schedules.service.OwnerScheduleRunService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;

@RestController
@RequestMapping("/api/owner/schedule-runs")
@RequiredArgsConstructor
@Tag(name = "Owner Schedule Run History API", description = "Authorized durable schedule occurrence history")
@SecurityRequirement(name = "bearerAuth")
public class OwnerScheduleRunController extends BaseController {

    private final OwnerScheduleRunService ownerScheduleRunService;

    @GetMapping
    @Operation(summary = "List authorized schedule run history")
    // from/to are absolute ISO-8601 instants; both bounds are inclusive.
    public ResponseEntity<Page<ScheduleRunResponse>> list(
            @RequestParam(required = false) Long propertyId,
            @RequestParam(required = false) Long scheduleId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) Instant from,
            @RequestParam(required = false) Instant to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int limit) {
        return ResponseEntity.ok(ownerScheduleRunService.list(getCurrentUserId(), propertyId, scheduleId, status,
                from, to, page, limit));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get an authorized schedule run")
    public ResponseEntity<ScheduleRunResponse> get(@PathVariable Long id) {
        return ResponseEntity.ok(ownerScheduleRunService.get(getCurrentUserId(), id));
    }
}
