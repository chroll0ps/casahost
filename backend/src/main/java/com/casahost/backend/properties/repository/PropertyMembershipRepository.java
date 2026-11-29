package com.casahost.backend.properties.repository;

import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.tenants.entity.MembershipStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface PropertyMembershipRepository extends JpaRepository<PropertyMembership, Long> {
    List<PropertyMembership> findByUserIdAndStatus(Long userId, MembershipStatus status);
    List<PropertyMembership> findByUserId(Long userId);
    Optional<PropertyMembership> findByUserIdAndPropertyId(Long userId, String propertyId);
    Optional<PropertyMembership> findByUserIdAndPropertyIdAndStatus(Long userId, String propertyId, MembershipStatus status);
    List<PropertyMembership> findByPropertyId(String propertyId);
    void deleteByUserId(Long userId);
}
