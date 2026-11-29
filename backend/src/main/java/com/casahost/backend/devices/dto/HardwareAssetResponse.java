package com.casahost.backend.devices.dto;

import com.casahost.backend.devices.entity.HardwareAssetStatus;
import com.casahost.backend.devices.entity.HardwareAssetType;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class HardwareAssetResponse {
    private Long id;
    private String assetName;
    private HardwareAssetType hardwareType;
    private String model;
    private String manufacturer;
    private String hardwareUid;
    private String serialNumber;
    private String macAddress;
    private String firmwareVersion;
    private String hardwareRevision;
    private HardwareAssetStatus status;
    private String notes;
    private LocalDate purchaseDate;
    private String vendor;
    private String purchaseReference;
    private BigDecimal cost;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    private Long controllerNodeId;
    private String controllerName;
    private Long propertyId;
    private String propertyName;
    private String tenantId;
    private String clientAccountName;
    private LocalDateTime assignedAt;
    private String controllerAvailability;
    private LocalDateTime lastSeenAt;
    private Long uptimeSeconds;
    private Long associatedDeviceCount;
    private Long desiredConfigurationVersion;
    private Long appliedConfigurationVersion;
    @Builder.Default
    private List<AssociatedDeviceResponse> associatedDevices = List.of();

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AssociatedDeviceResponse {
        private Long id;
        private String displayName;
        private String deviceType;
    }
}
