package com.casahost.backend.properties.dto;

import com.casahost.backend.properties.entity.PropertyStatus;
import com.casahost.backend.properties.entity.PropertyType;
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
public class AdminPropertyRequest {
    private String tenantId;

    @NotBlank(message = "Property name is required")
    private String name;

    @NotNull(message = "Property type is required")
    private PropertyType type;

    @NotBlank(message = "Address is required")
    private String address;

    @NotBlank(message = "City is required")
    private String city;

    @NotBlank(message = "Country is required")
    private String country;

    private String photoUrl;

    /** Optional until an existing property is explicitly configured. */
    private String timezone;

    @NotNull(message = "Owner is required for Property creation")
    private Long ownerId;

    @Builder.Default
    private PropertyStatus status = PropertyStatus.ACTIVE;
}
