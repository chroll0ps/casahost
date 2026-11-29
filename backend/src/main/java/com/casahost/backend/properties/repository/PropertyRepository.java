package com.casahost.backend.properties.repository;

import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface PropertyRepository extends JpaRepository<Property, Long> {
    List<Property> findByTenantId(String tenantId);
    List<Property> findByTenantIdAndStatus(String tenantId, PropertyStatus status);
    Optional<Property> findByIdAndTenantId(Long id, String tenantId);
    List<Property> findByIdInAndStatus(List<Long> ids, PropertyStatus status);
    List<Property> findByIdIn(List<Long> ids);
    List<Property> findByOwnerId(Long ownerId);
}
