package com.casahost.backend.ml.data.repository;

import com.casahost.backend.ml.data.entity.DeviceStateHistory;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface DeviceStateHistoryRepository extends JpaRepository<DeviceStateHistory, Long> {
    Optional<DeviceStateHistory> findTopByControllableDeviceIdOrderByStateRevisionDesc(Long deviceId);
}
