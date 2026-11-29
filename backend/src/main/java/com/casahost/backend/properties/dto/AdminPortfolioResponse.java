package com.casahost.backend.properties.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;
import java.util.Map;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminPortfolioResponse {
    private List<PortfolioItemDto> properties;
    private Map<String, Long> statusCounts;
    private List<String> locations;
    private List<String> owners;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class PortfolioItemDto {
        private Long id;
        private String name;
        private String city;
        private String country;
        private String ownerName;
        private String status;
        private long onlineDevices;
        private long totalDevices;
        private long totalControllers;
        private long alerts;
        private String createdAt;
    }
}
