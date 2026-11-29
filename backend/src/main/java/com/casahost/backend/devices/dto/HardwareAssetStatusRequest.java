package com.casahost.backend.devices.dto;

import com.casahost.backend.devices.entity.HardwareAssetStatus;

public record HardwareAssetStatusRequest(
    HardwareAssetStatus status
) {}
