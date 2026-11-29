package com.casahost.backend.ml.data.repository;

import com.casahost.backend.ml.data.entity.SensorTelemetryHistory;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface SensorTelemetryHistoryRepository extends JpaRepository<SensorTelemetryHistory, Long> {
    Optional<SensorTelemetryHistory> findTopByControllableDeviceIdAndCapabilityCodeOrderByObservedAtDesc(
            Long deviceId, String capabilityCode);
}
