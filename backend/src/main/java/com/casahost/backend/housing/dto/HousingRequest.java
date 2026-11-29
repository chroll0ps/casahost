package com.casahost.backend.housing.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Data
public class HousingRequest {
    @NotBlank(message = "Housing name is required")
    private String name;

    @NotBlank(message = "Housing type is required (e.g. APARTMENT, VILLA)")
    private String type;

    @NotBlank(message = "Address is required")
    private String address;

    @NotBlank(message = "City is required")
    private String city;

    @NotBlank(message = "Country is required")
    private String country;

    private String photoUrl;
    private String status;

    @NotNull(message = "Owner ID is required")
    private Long ownerId;
}
