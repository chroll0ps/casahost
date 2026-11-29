package com.casahost.backend.alerts.controller;

import com.casahost.backend.alerts.entity.Alert;
import com.casahost.backend.alerts.service.AlertService;
import com.casahost.backend.common.response.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/alerts")
@RequiredArgsConstructor
@Tag(name = "Safety Alerts", description = "Endpoints for managing alerts (security, gas, fire, water, etc.)")
public class AlertController {

    private final AlertService alertService;

    @GetMapping
    @Operation(summary = "Get list of all alerts in the system")
    public ResponseEntity<ApiResponse<List<Alert>>> getAllAlerts() {
        List<Alert> alerts = alertService.getAllAlerts();
        return ResponseEntity.ok(ApiResponse.success(alerts, "Alerts retrieved successfully"));
    }

    @GetMapping("/housing/{housingId}")
    @Operation(summary = "Get list of alerts for a specific housing")
    public ResponseEntity<ApiResponse<List<Alert>>> getAlertsByHousingId(@PathVariable Long housingId) {
        List<Alert> alerts = alertService.getAlertsByHousingId(housingId);
        return ResponseEntity.ok(ApiResponse.success(alerts, "Housing alerts retrieved successfully"));
    }

    @GetMapping("/housing/{housingId}/active")
    @Operation(summary = "Get list of active/unresolved alerts for a specific housing")
    public ResponseEntity<ApiResponse<List<Alert>>> getActiveAlertsByHousingId(@PathVariable Long housingId) {
        List<Alert> alerts = alertService.getActiveAlertsByHousingId(housingId);
        return ResponseEntity.ok(ApiResponse.success(alerts, "Active housing alerts retrieved successfully"));
    }

    @PostMapping
    @Operation(summary = "Trigger a manual alert (e.g. panic button, or test scenarios)")
    public ResponseEntity<ApiResponse<Alert>> triggerAlert(@RequestBody Alert alert) {
        Alert saved = alertService.createAlert(alert);
        return ResponseEntity.ok(ApiResponse.success(saved, "Alert triggered successfully"));
    }

    @PutMapping("/{id}/resolve")
    @Operation(summary = "Resolve an active alert")
    public ResponseEntity<ApiResponse<Alert>> resolveAlert(@PathVariable Long id) {
        Alert alert = alertService.resolveAlert(id);
        return ResponseEntity.ok(ApiResponse.success(alert, "Alert resolved successfully"));
    }
}
