package com.casahost.backend.dashboard.controller;

import com.casahost.backend.common.response.ApiResponse;
import com.casahost.backend.dashboard.dto.AdminDashboardOverviewResponse;
import com.casahost.backend.dashboard.service.DashboardService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/dashboard")
@RequiredArgsConstructor
@Tag(name = "Admin Executive Dashboard", description = "Endpoints for retrieving aggregate admin executive metrics and portfolio summaries")
public class AdminDashboardController {

    private final DashboardService dashboardService;

    @GetMapping("/overview")
    @Operation(summary = "Retrieve Admin Executive Dashboard overview metrics")
    public ResponseEntity<ApiResponse<AdminDashboardOverviewResponse>> getAdminOverview() {
        AdminDashboardOverviewResponse response = dashboardService.getAdminOverview();
        return ResponseEntity.ok(ApiResponse.success(response, "Admin executive dashboard overview retrieved successfully"));
    }
}
