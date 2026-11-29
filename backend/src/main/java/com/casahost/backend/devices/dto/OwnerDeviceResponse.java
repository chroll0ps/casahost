package com.casahost.backend.devices.dto;

import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.DeviceType;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OwnerDeviceResponse {
    private Long id;
    private String deviceKey;
    private String displayName;
    private DeviceType deviceType;
    private Long propertyId;
    private String propertyName;
    private Long roomId;
    private String roomName;
    private ConfigurationStatus configurationStatus;
    private String operationalState;
    private List<String> technicalCapabilities;
    private Boolean canView;
    private Boolean canControl;
    private List<String> allowedCommands;
    private String statePayload;
    private String latestTelemetry;
    private java.time.Instant updatedAt;
}
