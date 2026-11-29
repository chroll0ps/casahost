package com.casahost.backend.devices.dto;

import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.DeviceType;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminControllableDeviceResponse {

    private Long id;
    private String deviceKey;
    private String displayName;
    private DeviceType deviceType;
    private ConfigurationStatus configurationStatus;
    private Long propertyId;
    private Long roomId;
    private Long controllerNodeId;
    private String bindingType;
    private String bindingConfig;
    private List<AdminDeviceCapabilityDto> capabilities;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
