package com.casahost.backend.guestaccess.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** Request shape for the development-only G3 presentation harness. */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class PresentCredentialRequest {

    @NotNull
    @Positive
    private Long accessPointId;

    @NotBlank
    private String credentialType;

    @Size(max = 128)
    private String publicIdentifier;

    @Size(max = 32)
    private String pin;

    @Size(max = 256)
    private String qrToken;

    @NotBlank
    @Size(max = 128)
    private String accessRequestId;
}
