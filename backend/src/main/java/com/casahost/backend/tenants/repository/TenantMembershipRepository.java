package com.casahost.backend.tenants.repository;

import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.tenants.entity.TenantMembership;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface TenantMembershipRepository extends JpaRepository<TenantMembership, Long> {
    List<TenantMembership> findByUserIdAndStatus(Long userId, MembershipStatus status);
    List<TenantMembership> findByUserId(Long userId);
    Optional<TenantMembership> findByUserIdAndTenantId(Long userId, String tenantId);
    Optional<TenantMembership> findByUserIdAndTenantIdAndStatus(Long userId, String tenantId, MembershipStatus status);
    List<TenantMembership> findByTenantId(String tenantId);
    void deleteByUserId(Long userId);
}
