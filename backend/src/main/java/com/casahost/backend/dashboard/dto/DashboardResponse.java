package com.casahost.backend.dashboard.dto;

import com.casahost.backend.events.entity.Event;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DashboardResponse {
    private long totalHousings;
    private long totalDevices;
    private long activeAlertsCount;
    private double currentEnergyConsumptionKwh;
    private String securityStatus; // SECURED, WARNING, DANGER
    private List<Event> recentEvents;
    private List<Double> weeklyEnergyUsage; // simulated data for graphs
}
