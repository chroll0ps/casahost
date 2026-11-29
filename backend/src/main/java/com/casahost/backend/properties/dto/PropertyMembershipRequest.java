package com.casahost.backend.properties.dto;

import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.tenants.entity.MembershipStatus;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PropertyMembershipRequest {
    @NotNull(message = "userId is required")
    private Long userId;

    @NotNull(message = "role is required")
    @Builder.Default
    private PropertyRole role = PropertyRole.OWNER_PRIMARY;

    @Builder.Default
    private MembershipStatus status = MembershipStatus.ACTIVE;

    private LocalDateTime validFrom;
    private LocalDateTime validUntil;
}
