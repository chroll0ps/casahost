package com.casahost.backend.devices.repository;

import com.casahost.backend.devices.entity.ControllerNode;
import com.casahost.backend.devices.entity.ControllerStatus;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Collection;
import java.util.Optional;

public interface ControllerNodeRepository extends JpaRepository<ControllerNode, Long> {
    Optional<ControllerNode> findByControllerKey(String controllerKey);
    List<ControllerNode> findByStatus(ControllerStatus status);
    Optional<ControllerNode> findByBoxId(String boxId);
    Optional<ControllerNode> findByHardwareAssetId(Long hardwareAssetId);

    List<ControllerNode> findByHardwareAssetIdIn(Collection<Long> hardwareAssetIds);
    List<ControllerNode> findByPropertyId(Long propertyId);
    List<ControllerNode> findByPropertyIdAndRoomId(Long propertyId, Long roomId);
    List<ControllerNode> findByRoomId(Long roomId);
    long countByRoomId(Long roomId);
}
