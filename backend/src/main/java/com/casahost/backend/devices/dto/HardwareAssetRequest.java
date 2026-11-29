package com.casahost.backend.devices.dto;

import com.casahost.backend.devices.entity.HardwareAssetStatus;
import com.casahost.backend.devices.entity.HardwareAssetType;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDate;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class HardwareAssetRequest {
    @NotBlank(message = "Asset name is required")
    private String assetName;
    @NotNull(message = "Hardware type is required")
    private HardwareAssetType hardwareType;
    private String model;
    private String manufacturer;
    @NotBlank(message = "Serial / Hardware UID is required")
    private String hardwareUid;
    private String macAddress;
    private String firmwareVersion;
    private String hardwareRevision;
    private HardwareAssetStatus status;
    private String notes;
    private LocalDate purchaseDate;
    private String vendor;
    private String purchaseReference;
    @DecimalMin(value = "0", inclusive = true, message = "Cost cannot be negative")
    private BigDecimal cost;
}
