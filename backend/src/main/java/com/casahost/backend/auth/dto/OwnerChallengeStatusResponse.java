package com.casahost.backend.auth.dto;

import com.casahost.backend.auth.entity.ChallengeStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OwnerChallengeStatusResponse {
    private String challengeId;
    private ChallengeStatus status;
}
