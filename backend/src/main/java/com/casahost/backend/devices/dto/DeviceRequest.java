package com.casahost.backend.devices.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Data
public class DeviceRequest {
    @NotBlank(message = "Device name is required")
    private String name;

    @NotBlank(message = "Device type is required (e.g. LIGHT, DOOR, AIR_CONDITIONER, SENSOR)")
    private String type;

    private String status;

    @NotNull(message = "Housing ID is required")
    private Long housingId;

    private Long roomId;

    private String boxId;
}
