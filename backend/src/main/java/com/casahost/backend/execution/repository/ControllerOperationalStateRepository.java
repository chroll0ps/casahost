package com.casahost.backend.execution.repository;

import com.casahost.backend.execution.entity.ControllerOperationalState;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import jakarta.persistence.LockModeType;

import java.util.Optional;
import java.util.Collection;
import java.util.List;

@Repository
public interface ControllerOperationalStateRepository extends JpaRepository<ControllerOperationalState, Long> {
    Optional<ControllerOperationalState> findByControllerNodeId(Long controllerNodeId);

    /** Serializes availability transitions for the same controller so a
     * retained ONLINE/OFFLINE replay cannot produce duplicate semantic SSE
     * events when inbound MQTT work is processed concurrently. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from ControllerOperationalState s where s.controllerNodeId = :controllerNodeId")
    Optional<ControllerOperationalState> findByControllerNodeIdForUpdate(@Param("controllerNodeId") Long controllerNodeId);
    List<ControllerOperationalState> findByControllerNodeIdIn(Collection<Long> controllerNodeIds);
}
