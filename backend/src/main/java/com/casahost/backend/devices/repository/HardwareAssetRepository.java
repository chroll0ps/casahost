package com.casahost.backend.devices.repository;

import com.casahost.backend.devices.entity.HardwareAsset;
import com.casahost.backend.devices.entity.HardwareAssetStatus;
import com.casahost.backend.devices.entity.HardwareAssetType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface HardwareAssetRepository extends JpaRepository<HardwareAsset, Long> {
    Optional<HardwareAsset> findByHardwareUidIgnoreCase(String hardwareUid);
    Optional<HardwareAsset> findByMacAddressIgnoreCase(String macAddress);

    @Query("""
        select a from HardwareAsset a
        where (:search = '' or (lower(a.assetName) like lower(concat('%', :search, '%'))
          or lower(a.hardwareUid) like lower(concat('%', :search, '%'))
          or lower(coalesce(a.model, '')) like lower(concat('%', :search, '%'))
          or lower(coalesce(a.manufacturer, '')) like lower(concat('%', :search, '%'))))
          and (:hardwareType is null or a.hardwareType = :hardwareType)
          and (:status is null or a.status = :status)
          and (:propertyId is null or exists (select 1 from ControllerNode n where n.hardwareAsset.id = a.id and n.propertyId = :propertyId))
        order by a.updatedAt desc, a.id desc
        """)
    Page<HardwareAsset> search(@Param("search") String search,
                               @Param("hardwareType") HardwareAssetType hardwareType,
                               @Param("status") HardwareAssetStatus status,
                               @Param("propertyId") Long propertyId,
                               Pageable pageable);

    @Query("select a from HardwareAsset a where a.status = :status and a.hardwareType = :hardwareType and not exists (select 1 from ControllerNode n where n.hardwareAsset.id = a.id)")
    List<HardwareAsset> findAvailableForController(@Param("hardwareType") HardwareAssetType hardwareType,
                                                   @Param("status") HardwareAssetStatus status);

    long countByStatus(HardwareAssetStatus status);
}
