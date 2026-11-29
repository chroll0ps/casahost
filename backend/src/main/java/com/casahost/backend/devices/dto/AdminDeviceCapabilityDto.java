package com.casahost.backend.devices.dto;

import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.ValueType;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AdminDeviceCapabilityDto {

    private Long id;

    @NotNull(message = "Capability code is required")
    private CapabilityCode capabilityCode;

    @NotNull(message = "Value type is required")
    @Builder.Default
    private ValueType valueType = ValueType.ACTION;

    private BigDecimal minValue;
    private BigDecimal maxValue;
    private String unit;
    private String allowedValuesJson;
}
