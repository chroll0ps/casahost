package com.casahost.backend.devices.repository;

import com.casahost.backend.devices.entity.Device;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import java.util.List;

@Repository
public interface DeviceRepository extends JpaRepository<Device, Long> {
    List<Device> findByHousingId(Long housingId);
    List<Device> findByRoomId(Long roomId);
    List<Device> findByBoxId(String boxId);
    long countByHousingId(Long housingId);
    long countByRoomId(Long roomId);
}
