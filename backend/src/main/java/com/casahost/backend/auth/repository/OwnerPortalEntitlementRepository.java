package com.casahost.backend.auth.repository;

import com.casahost.backend.auth.entity.OwnerPortalEntitlement;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface OwnerPortalEntitlementRepository extends JpaRepository<OwnerPortalEntitlement, Long> {
    Optional<OwnerPortalEntitlement> findByUserId(Long userId);
    Optional<OwnerPortalEntitlement> findByInvitationReference(String invitationReference);
    List<OwnerPortalEntitlement> findByUserIdAndTenantId(Long userId, String tenantId);
    void deleteByUserId(Long userId);
}
