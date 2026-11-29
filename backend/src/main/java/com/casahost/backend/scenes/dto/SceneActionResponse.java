package com.casahost.backend.scenes.dto;

import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.DeviceType;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.Builder;
import lombok.Value;

@Value
@Builder
public class SceneActionResponse {
    Long id;
    Long deviceId;
    String deviceKey;
    String deviceDisplayName;
    Long roomId;
    DeviceType deviceType;
    CapabilityCode capabilityCode;
    JsonNode parameters;
    Integer executionOrder;
    boolean enabled;
}
