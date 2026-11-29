package com.casahost.backend.devices.dto;

import com.casahost.backend.devices.entity.ConfigurationStatus;
import com.casahost.backend.devices.entity.DeviceType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.ArrayList;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminControllableDeviceRequest {

    @NotBlank(message = "Display name is required")
    private String displayName;

    @NotNull(message = "Device type is required")
    private DeviceType deviceType;

    private Long roomId;

    private Long controllerNodeId;

    @Builder.Default
    private ConfigurationStatus configurationStatus = ConfigurationStatus.ACTIVE;

    @Builder.Default
    private List<AdminDeviceCapabilityDto> capabilities = new ArrayList<>();
}
