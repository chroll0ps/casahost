package com.casahost.backend.auth.dto;

import com.casahost.backend.auth.entity.DeviceType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ActivationVerifyRequest {

    @NotNull(message = "User ID is required")
    private Long userId;

    @NotBlank(message = "PIN is required")
    @Pattern(regexp = "^[0-9]{6}$", message = "PIN must be 6 digits")
    private String pin;

    @NotBlank(message = "Device name is required")
    private String deviceName;

    @Builder.Default
    private DeviceType deviceType = DeviceType.PHONE;

    @NotBlank(message = "Credential fingerprint is required")
    private String credentialFingerprint;

    /** Optional device-bound approval public key. Private key never leaves the device. */
    private String approvalPublicKey;

    /** Currently supported value: RSA_SHA256 (RSA-2048 PKCS#1 v1.5 with SHA-256). */
    private String approvalKeyAlgorithm;
}
