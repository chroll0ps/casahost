package com.casahost.backend.rules.repository;

import com.casahost.backend.rules.entity.Rule;
import com.casahost.backend.rules.entity.RuleTriggerType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface RuleRepository extends JpaRepository<Rule, Long> {

    @Query("""
            select distinct r from Rule r
            join fetch r.property p
            join fetch r.scene s
            join fetch r.sourceDevice d
            where r.deletedAt is null
              and p.id in :propertyIds
              and (:propertyId is null or p.id = :propertyId)
              and (:enabled is null or r.enabled = :enabled)
              and (:triggerType is null or r.triggerType = :triggerType)
              and (:sourceDeviceId is null or d.id = :sourceDeviceId)
            order by r.updatedAt desc, r.id desc
            """)
    List<Rule> findVisible(@Param("propertyIds") Collection<Long> propertyIds,
                           @Param("propertyId") Long propertyId,
                           @Param("enabled") Boolean enabled,
                           @Param("triggerType") RuleTriggerType triggerType,
                           @Param("sourceDeviceId") Long sourceDeviceId);

    @Query("""
            select r from Rule r
            join fetch r.property
            join fetch r.scene
            join fetch r.sourceDevice
            join fetch r.createdByUser
            where r.id = :id and r.deletedAt is null
            """)
    Optional<Rule> findVisibleById(@Param("id") Long id);

    @Query("""
            select r.id from Rule r
            where r.sourceDevice.id = :sourceDeviceId
              and r.triggerType = com.casahost.backend.rules.entity.RuleTriggerType.TELEMETRY_THRESHOLD
              and r.enabled = true
              and r.deletedAt is null
            order by r.id
            """)
    List<Long> findEnabledTelemetryRuleIdsBySourceDeviceId(@Param("sourceDeviceId") Long sourceDeviceId);

    @Query("""
            select r.id from Rule r
            where r.property.id = :propertyId
              and r.sourceDevice.id = :sourceDeviceId
              and r.triggerType = com.casahost.backend.rules.entity.RuleTriggerType.DEVICE_STATE_CHANGED
              and r.enabled = true
              and r.deletedAt is null
            order by r.id
            """)
    List<Long> findEnabledDeviceStateRuleIdsByPropertyIdAndSourceDeviceId(
            @Param("propertyId") Long propertyId,
            @Param("sourceDeviceId") Long sourceDeviceId);
}
