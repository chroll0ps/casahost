package com.casahost.backend.properties.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ActivationReadinessResponse {

    private Long propertyId;
    private boolean configurationReady;
    private boolean operationalReady;
    private int readinessScore;

    private PropertySummaryDto property;
    private RoomsSummaryDto rooms;
    private ControllersSummaryDto controllers;
    private DevicesSummaryDto devices;
    private CapabilitiesSummaryDto capabilities;
    private BindingsSummaryDto bindings;
    private ConnectivitySummaryDto connectivity;
    private OwnerSummaryDto owner;

    private List<String> blockers;
    private List<String> warnings;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class PropertySummaryDto {
        private boolean ready;
        private String name;
        private String code;
        private String ownerName;
        private String location;
        private String status;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RoomsSummaryDto {
        private boolean ready;
        private int count;
        private List<String> roomNames;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ControllersSummaryDto {
        private boolean ready;
        private int count;
        private List<ControllerItemDto> items;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ControllerItemDto {
        private Long id;
        private String controllerKey;
        private String name;
        private String controllerType;
        private String availability;
        private Long configurationVersion;
        private Long appliedConfigurationVersion;
        private boolean ready;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class DevicesSummaryDto {
        private boolean ready;
        private int count;
        private List<DeviceItemDto> items;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class DeviceItemDto {
        private Long id;
        private String displayName;
        private String deviceType;
        private String roomName;
        private String controllerName;
        private boolean ready;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CapabilitiesSummaryDto {
        private boolean ready;
        private int count;
        private boolean valid;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class BindingsSummaryDto {
        private boolean ready;
        private int configuredCount;
        private int totalDevices;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ConnectivitySummaryDto {
        private boolean ready;
        private int onlineCount;
        private int totalControllers;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class OwnerSummaryDto {
        private boolean ready;
        private String name;
        private String email;
        private boolean pinConfigured;
    }
}
