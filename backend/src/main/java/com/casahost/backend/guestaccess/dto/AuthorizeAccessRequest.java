package com.casahost.backend.guestaccess.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class AuthorizeAccessRequest {

    @NotNull
    private Long accessPointId;

    @NotNull
    private Long accessPassId;

    @NotBlank
    @Size(max = 128)
    private String accessRequestId;
}
