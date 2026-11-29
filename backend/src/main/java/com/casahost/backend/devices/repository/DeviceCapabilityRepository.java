package com.casahost.backend.devices.repository;

import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.entity.DeviceCapability;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface DeviceCapabilityRepository extends JpaRepository<DeviceCapability, Long> {
    List<DeviceCapability> findByControllableDeviceId(Long controllableDeviceId);
    List<DeviceCapability> findAllByControllableDeviceIdIn(List<Long> controllableDeviceIds);
    Optional<DeviceCapability> findByControllableDeviceIdAndCapabilityCode(Long controllableDeviceId, CapabilityCode capabilityCode);
}
