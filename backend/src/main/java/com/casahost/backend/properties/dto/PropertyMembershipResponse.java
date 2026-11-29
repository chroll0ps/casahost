package com.casahost.backend.properties.dto;

import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.tenants.entity.MembershipStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PropertyMembershipResponse {
    private Long id;
    private Long userId;
    private String propertyId;
    private PropertyRole role;
    private MembershipStatus status;
    private String userEmail;
    private String userFirstName;
    private String userLastName;
    private LocalDateTime validFrom;
    private LocalDateTime validUntil;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
