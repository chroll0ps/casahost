package com.casahost.backend.auth.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OwnerChallengeApproveRequest {
    /** Legacy wire field; never used as an identity authority. */
    @Deprecated
    private Long userId;
    /** Optional hint only; the challenge-bound device remains authoritative. */
    private Long trustedDeviceId;
    /** Exact server-issued canonical payload returned by the approval preview. */
    private String approvalPayload;
    /** Base64 RSA PKCS#1 v1.5 SHA-256 signature created by the native keystore. */
    private String signature;
    /** Legacy signature alias; accepted only to fail verification, never as fake proof. */
    @Deprecated
    private String approvalSignature;
}
