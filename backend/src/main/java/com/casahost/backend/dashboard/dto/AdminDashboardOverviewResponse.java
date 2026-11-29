package com.casahost.backend.dashboard.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminDashboardOverviewResponse {
    private long totalOwners;
    private long totalProperties;
    private long totalRooms;
    private long totalControllableDevices;
    private long totalControllers;
    private long controllersOnline;
    private long controllersOffline;
    private long activeAlerts;
    private List<PropertySummaryDto> properties;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class PropertySummaryDto {
        private Long id;
        private String name;
        private String ownerName;
        private String location;
        private String status;
        private long connectedDevices;
        private long totalDevices;
        private long alerts;
    }
}
