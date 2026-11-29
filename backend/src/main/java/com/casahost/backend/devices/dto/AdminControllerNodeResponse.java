package com.casahost.backend.devices.dto;

import com.casahost.backend.devices.entity.ControllerNodeType;
import com.casahost.backend.devices.entity.ControllerStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminControllerNodeResponse {

    private Long id;
    private String controllerKey;
    private String name;
    private ControllerNodeType controllerType;
    private Long propertyId;
    private Long roomId;
    private String boxId;
    private String hardwareUid;
    private String macAddress;
    private String firmwareVersion;
    private ControllerStatus status;
    private AdminControllerNodeRequest.ProvisioningMode provisioningMode;
    private Long hardwareAssetId;
    private String hardwareAssetName;
    private String hardwareAssetUid;
    private String hardwareAssetStatus;
    private java.time.LocalDateTime hardwareAssignedAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
