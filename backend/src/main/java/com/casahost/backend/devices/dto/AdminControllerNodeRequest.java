package com.casahost.backend.devices.dto;

import com.casahost.backend.devices.entity.ControllerNodeType;
import com.casahost.backend.devices.entity.ControllerStatus;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminControllerNodeRequest {

    @NotBlank(message = "Controller name is required")
    private String name;

    @NotNull(message = "Controller type is required")
    private ControllerNodeType controllerType;

    private Long roomId;

    private String boxId;

    private String hardwareUid;

    private String macAddress;

    private String firmwareVersion;

    @Builder.Default
    private ControllerStatus status = ControllerStatus.ACTIVE;

    /** PHYSICAL consumes an available HardwareAsset; SIMULATION leaves it null. */
    private ProvisioningMode provisioningMode;

    private Long hardwareAssetId;

    public enum ProvisioningMode { PHYSICAL, SIMULATION }
}
