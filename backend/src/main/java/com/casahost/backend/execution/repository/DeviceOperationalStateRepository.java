package com.casahost.backend.execution.repository;

import com.casahost.backend.execution.entity.DeviceOperationalState;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface DeviceOperationalStateRepository extends JpaRepository<DeviceOperationalState, Long> {
    Optional<DeviceOperationalState> findByControllableDeviceId(Long controllableDeviceId);

    /** Serializes concurrent STATE revisions for an existing operational row. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select state from DeviceOperationalState state where state.controllableDeviceId = :deviceId")
    Optional<DeviceOperationalState> findByControllableDeviceIdForUpdate(@Param("deviceId") Long deviceId);

    List<DeviceOperationalState> findByControllableDeviceIdIn(List<Long> controllableDeviceIds);
}
