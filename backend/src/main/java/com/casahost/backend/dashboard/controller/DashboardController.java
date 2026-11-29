package com.casahost.backend.dashboard.controller;

import com.casahost.backend.common.response.ApiResponse;
import com.casahost.backend.dashboard.dto.DashboardResponse;
import com.casahost.backend.dashboard.service.DashboardService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/dashboard")
@RequiredArgsConstructor
@Tag(name = "Dashboard Metrics", description = "Endpoints for retrieving home monitoring widgets and aggregated statistics")
public class DashboardController {

    private final DashboardService dashboardService;

    @GetMapping
    @Operation(summary = "Retrieve global dashboard metrics for the authenticated user")
    public ResponseEntity<ApiResponse<DashboardResponse>> getGlobalDashboard() {
        DashboardResponse response = dashboardService.getDashboardMetrics(null);
        return ResponseEntity.ok(ApiResponse.success(response, "Global dashboard metrics retrieved successfully"));
    }

    @GetMapping("/housing/{housingId}")
    @Operation(summary = "Retrieve dashboard metrics for a specific housing")
    public ResponseEntity<ApiResponse<DashboardResponse>> getHousingDashboard(@PathVariable Long housingId) {
        DashboardResponse response = dashboardService.getDashboardMetrics(housingId);
        return ResponseEntity.ok(ApiResponse.success(response, "Housing dashboard metrics retrieved successfully"));
    }
}
