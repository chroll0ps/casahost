package com.casahost.backend.tenants.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.tenants.dto.TenantSummaryDto;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.Tenant;
import com.casahost.backend.tenants.entity.TenantMembership;
import com.casahost.backend.tenants.repository.TenantMembershipRepository;
import com.casahost.backend.tenants.repository.TenantRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

@Service
@RequiredArgsConstructor
public class TenantService {

    private final TenantRepository tenantRepository;
    private final TenantMembershipRepository tenantMembershipRepository;

    @Transactional(readOnly = true)
    public List<TenantSummaryDto> getTenantSummariesForUser(Long userId) {
        List<TenantMembership> memberships = tenantMembershipRepository.findByUserIdAndStatus(userId, MembershipStatus.ACTIVE);
        List<TenantSummaryDto> dtos = new ArrayList<>();

        for (TenantMembership tm : memberships) {
            tenantRepository.findById(tm.getTenantId()).ifPresent(tenant -> {
                dtos.add(TenantSummaryDto.builder()
                        .id(tenant.getId())
                        .name(tenant.getName())
                        .code(tenant.getCode())
                        .tier(tenant.getTier())
                        .role(tm.getRole())
                        .status(tm.getStatus())
                        .build());
            });
        }

        // If user has no explicit memberships yet, check default global tenant
        if (dtos.isEmpty()) {
            tenantRepository.findById("tenant-casahost-global-01").ifPresent(tenant -> {
                dtos.add(TenantSummaryDto.builder()
                        .id(tenant.getId())
                        .name(tenant.getName())
                        .code(tenant.getCode())
                        .tier(tenant.getTier())
                        .role(com.casahost.backend.tenants.entity.TenantRole.MEMBER)
                        .status(MembershipStatus.ACTIVE)
                        .build());
            });
        }

        return dtos;
    }

    @Transactional(readOnly = true)
    public void validateTenantMembership(Long userId, String tenantId) {
        Optional<TenantMembership> membership = tenantMembershipRepository.findByUserIdAndTenantIdAndStatus(userId, tenantId, MembershipStatus.ACTIVE);
        if (membership.isEmpty()) {
            throw new CustomException("User does not have an active membership in tenant " + tenantId, HttpStatus.FORBIDDEN, "CROSS_TENANT");
        }
    }
}
