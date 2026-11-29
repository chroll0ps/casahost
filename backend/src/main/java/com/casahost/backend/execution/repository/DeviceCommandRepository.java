package com.casahost.backend.execution.repository;

import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.DeviceCommand;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import jakarta.persistence.LockModeType;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Repository
public interface DeviceCommandRepository extends JpaRepository<DeviceCommand, Long> {
    Optional<DeviceCommand> findByRequestId(String requestId);

    /** Serializes terminal transitions with the expiry watchdog. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select command from DeviceCommand command where command.requestId = :requestId")
    Optional<DeviceCommand> findByRequestIdForUpdate(@Param("requestId") String requestId);

    List<DeviceCommand> findByStatusInAndExpiresAtBefore(List<CommandStatus> statuses, Instant now);
    List<DeviceCommand> findByControllableDeviceIdOrderByRequestedAtDesc(Long controllableDeviceId);

    /**
     * Bounded direct-command candidates for the property-scoped Activity read
     * model.  Commands linked to a SceneExecution are deliberately excluded;
     * those commands are child actions of their Scene/Rule/Schedule activity.
     */
    @Query("""
            select command from DeviceCommand command
            where command.sceneExecution is null
              and not exists (
                    select action.id from SceneExecutionAction action
                    where action.deviceCommand = command
                  )
              and command.controllableDeviceId in (
                    select device.id from ControllableDevice device
                    where device.propertyId = :propertyId
                  )
              and (
                    command.requestedAt < :cursorTime
                    or (command.requestedAt = :cursorTime
                        and (:cursorRank > 1 or (:cursorRank = 1 and command.id < :cursorId)))
                  )
            order by command.requestedAt desc, command.id desc
            """)
    List<DeviceCommand> findActivityCandidates(@Param("propertyId") Long propertyId,
                                               @Param("cursorTime") Instant cursorTime,
                                               @Param("cursorRank") Integer cursorRank,
                                               @Param("cursorId") Long cursorId,
                                               org.springframework.data.domain.Pageable pageable);

    /** Property-scoped direct command detail lookup used by Activity details. */
    @Query("""
            select command from DeviceCommand command
            where command.id = :id
              and command.sceneExecution is null
              and not exists (
                    select action.id from SceneExecutionAction action
                    where action.deviceCommand = command
                  )
              and command.controllableDeviceId in (
                    select device.id from ControllableDevice device
                    where device.propertyId = :propertyId
                  )
            """)
    Optional<DeviceCommand> findDirectActivityById(@Param("id") Long id, @Param("propertyId") Long propertyId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            update DeviceCommand command
               set command.status = :sentStatus,
                   command.sentAt = :sentAt
             where command.requestId = :requestId
               and command.status = :pendingStatus
            """)
    int markSentIfPending(
            @Param("requestId") String requestId,
            @Param("pendingStatus") CommandStatus pendingStatus,
            @Param("sentStatus") CommandStatus sentStatus,
            @Param("sentAt") Instant sentAt);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            update DeviceCommand command
               set command.status = :failedStatus,
                   command.failureCode = :failureCode,
                   command.completedAt = :completedAt
             where command.requestId = :requestId
               and command.status = :pendingStatus
            """)
    int markPublishFailedIfPending(
            @Param("requestId") String requestId,
            @Param("pendingStatus") CommandStatus pendingStatus,
            @Param("failedStatus") CommandStatus failedStatus,
            @Param("failureCode") String failureCode,
            @Param("completedAt") Instant completedAt);
}
