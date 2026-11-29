package com.casahost.backend.execution.repository;

import com.casahost.backend.execution.entity.DeviceControllerBinding;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface DeviceControllerBindingRepository extends JpaRepository<DeviceControllerBinding, Long> {
    Optional<DeviceControllerBinding> findByControllableDeviceId(Long controllableDeviceId);
    List<DeviceControllerBinding> findByControllableDeviceIdIn(List<Long> controllableDeviceIds);
}
