package com.casahost.backend.devices.repository;

import com.casahost.backend.devices.entity.ControllableDevice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ControllableDeviceRepository extends JpaRepository<ControllableDevice, Long> {
    Optional<ControllableDevice> findByDeviceKey(String deviceKey);
    Optional<ControllableDevice> findByIdAndPropertyId(Long id, Long propertyId);
    List<ControllableDevice> findByPropertyId(Long propertyId);
    List<ControllableDevice> findByPropertyIdIn(List<Long> propertyIds);
    List<ControllableDevice> findByPropertyIdAndRoomId(Long propertyId, Long roomId);
    List<ControllableDevice> findByRoomId(Long roomId);
    long countByRoomId(Long roomId);
    long countByControllerNodeId(Long controllerNodeId);
    List<ControllableDevice> findByControllerNodeId(Long controllerNodeId);
    List<ControllableDevice> findByControllerNodeIdIn(Collection<Long> controllerNodeIds);

    /**
     * Single-row command target projection.  Owner command authorization is a
     * hot path, so keep the property/tenant/capability/permission and
     * controller readiness checks on one database round trip.  The result is
     * deliberately scalar: no public DTO or client-supplied provenance is
     * involved.
     */
    @Query(value = """
            select d.id,
                   d.device_key,
                   d.display_name,
                   d.device_type,
                   d.configuration_status,
                   d.property_id,
                   d.controller_node_id,
                   cn.id,
                   cn.controller_key,
                   cn.status,
                   cn.configuration_version,
                   b.id,
                   cos.availability_status,
                   cos.applied_configuration_version,
                   cos.last_seen_at,
                   case when exists (
                                select 1 from device_capabilities dc
                                where dc.controllable_device_id = d.id
                                  and dc.capability_code = :requestedCommand
                            )
                            and not exists (
                                select 1 from user_device_permissions udp
                                where udp.user_id = :userId
                                  and udp.controllable_device_id = d.id
                                  and udp.status = 'ACTIVE'
                                  and (udp.valid_from is null or udp.valid_from <= now())
                                  and (udp.valid_until is null or udp.valid_until >= now())
                                  and udp.control_effect = 'DENY'
                            )
                            and (
                                exists (
                                    select 1 from user_device_command_permissions ucp
                                    join user_device_permissions udp_allow
                                      on udp_allow.id = ucp.user_device_permission_id
                                    where udp_allow.user_id = :userId
                                      and udp_allow.controllable_device_id = d.id
                                      and udp_allow.status = 'ACTIVE'
                                      and (udp_allow.valid_from is null or udp_allow.valid_from <= now())
                                      and (udp_allow.valid_until is null or udp_allow.valid_until >= now())
                                      and ucp.capability_code = :requestedCommand
                                      and ucp.effect = 'ALLOW'
                                )
                                or (
                                    not exists (
                                        select 1 from user_device_command_permissions ucp_deny
                                        join user_device_permissions udp_deny
                                          on udp_deny.id = ucp_deny.user_device_permission_id
                                        where udp_deny.user_id = :userId
                                          and udp_deny.controllable_device_id = d.id
                                          and udp_deny.status = 'ACTIVE'
                                          and (udp_deny.valid_from is null or udp_deny.valid_from <= now())
                                          and (udp_deny.valid_until is null or udp_deny.valid_until >= now())
                                          and ucp_deny.capability_code = :requestedCommand
                                          and ucp_deny.effect = 'DENY'
                                    )
                                    and (pm.role = 'OWNER_PRIMARY'
                                         or (pm.role = 'OWNER_FAMILY' and :requestedCommand <> 'UNLOCK'))
                                )
                            )
                       then true else false end as requested_allowed,
                   cn.physical_source
            from controllable_devices d
            join housings p on p.id = d.property_id
            join property_memberships pm
              on pm.user_id = :userId
             and pm.property_id = cast(d.property_id as varchar)
             and pm.status = 'ACTIVE'
            join tenant_memberships tm
              on tm.user_id = :userId
             and tm.tenant_id = p.tenant_id
             and tm.status = 'ACTIVE'
            left join controller_nodes cn on cn.id = d.controller_node_id
            left join device_controller_bindings b on b.controllable_device_id = d.id
            left join controller_operational_states cos on cos.controller_node_id = d.controller_node_id
            where d.id = :deviceId
              and d.configuration_status = 'ACTIVE'
              and p.status = 'ACTIVE'
              and pm.role in ('OWNER_PRIMARY', 'OWNER_FAMILY')
            limit 1
            """, nativeQuery = true)
    List<Object[]> findOwnerCommandTarget(@Param("userId") Long userId,
                                          @Param("deviceId") Long deviceId,
                                          @Param("requestedCommand") String requestedCommand);

    @Query("select d.controllerNodeId, count(d) from ControllableDevice d where d.controllerNodeId in :controllerNodeIds group by d.controllerNodeId")
    List<Object[]> countByControllerNodeIds(@Param("controllerNodeIds") Collection<Long> controllerNodeIds);
}
