package com.casahost.backend.auth.dto;

import jakarta.validation.constraints.NotBlank;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ApprovalKeyRegistrationRequest {
    @NotBlank(message = "Approval public key is required")
    private String approvalPublicKey;

    @NotBlank(message = "Approval key algorithm is required")
    private String approvalKeyAlgorithm;
}
