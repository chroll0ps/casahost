package com.casahost.backend.schedules.controller;

import com.casahost.backend.common.controller.BaseController;
import com.casahost.backend.schedules.dto.CreateScheduleRequest;
import com.casahost.backend.schedules.dto.ScheduleDetailResponse;
import com.casahost.backend.schedules.dto.ScheduleSummaryResponse;
import com.casahost.backend.schedules.dto.UpdateScheduleRequest;
import com.casahost.backend.schedules.service.ScheduleService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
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
@RequestMapping("/api/owner/schedules")
@RequiredArgsConstructor
@Tag(name = "Owner Schedules API", description = "Authorized schedule definitions for the CASAHOST Owner Web")
@SecurityRequirement(name = "bearerAuth")
public class OwnerScheduleController extends BaseController {

    private final ScheduleService scheduleService;

    @GetMapping
    @Operation(summary = "List schedules visible to the current owner")
    public ResponseEntity<List<ScheduleSummaryResponse>> list(
            @RequestParam(required = false) Long propertyId,
            @RequestParam(required = false) Boolean enabled) {
        return ResponseEntity.ok(scheduleService.list(getCurrentUserId(), propertyId, enabled));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get an authorized schedule detail")
    public ResponseEntity<ScheduleDetailResponse> get(@PathVariable Long id) {
        return ResponseEntity.ok(scheduleService.get(getCurrentUserId(), id));
    }

    @PostMapping
    @Operation(summary = "Create a schedule definition")
    public ResponseEntity<ScheduleDetailResponse> create(@Valid @RequestBody CreateScheduleRequest request) {
        ScheduleDetailResponse created = scheduleService.create(getCurrentUserId(), request);
        return ResponseEntity.created(URI.create("/api/owner/schedules/" + created.getId())).body(created);
    }

    @PutMapping("/{id}")
    @Operation(summary = "Replace a schedule definition with optimistic locking")
    public ResponseEntity<ScheduleDetailResponse> update(@PathVariable Long id,
                                                          @Valid @RequestBody UpdateScheduleRequest request) {
        return ResponseEntity.ok(scheduleService.update(getCurrentUserId(), id, request));
    }

    @PostMapping("/{id}/skip")
    @Operation(summary = "Skip the upcoming planned occurrence for a schedule")
    public ResponseEntity<ScheduleDetailResponse> skip(@PathVariable Long id) {
        return ResponseEntity.ok(scheduleService.skipNextOccurrence(getCurrentUserId(), id));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Archive a schedule definition")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        scheduleService.archive(getCurrentUserId(), id);
        return ResponseEntity.noContent().build();
    }
}
