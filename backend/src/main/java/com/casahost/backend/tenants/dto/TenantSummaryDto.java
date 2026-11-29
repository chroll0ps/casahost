package com.casahost.backend.tenants.dto;

import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.TenantRole;
import com.casahost.backend.tenants.entity.TenantTier;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TenantSummaryDto {
    private String id;
    private String name;
    private String code;
    private TenantTier tier;
    private TenantRole role;
    private MembershipStatus status;
}
