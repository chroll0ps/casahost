package com.casahost.backend.schedules.repository;

import com.casahost.backend.schedules.entity.ScheduleRun;
import com.casahost.backend.schedules.entity.ScheduleRunStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface ScheduleRunRepository extends JpaRepository<ScheduleRun, Long>, JpaSpecificationExecutor<ScheduleRun> {

    /** Bounded schedule-run candidates for the unified Activity feed. */
    @Query("""
            select run from ScheduleRun run
            join fetch run.schedule schedule
            join fetch schedule.scene scene
            join fetch run.property property
            left join fetch run.sceneExecution sceneExecution
            where run.property.id = :propertyId
              and schedule.property.id = :propertyId
              and scene.property.id = :propertyId
              and (
                    run.plannedAt < :cursorTime
                    or (run.plannedAt = :cursorTime
                        and (:cursorRank > 4 or (:cursorRank = 4 and run.id < :cursorId)))
                  )
            order by run.plannedAt desc, run.id desc
            """)
    List<ScheduleRun> findActivityCandidates(@Param("propertyId") Long propertyId,
                                             @Param("cursorTime") Instant cursorTime,
                                             @Param("cursorRank") Integer cursorRank,
                                             @Param("cursorId") Long cursorId,
                                             org.springframework.data.domain.Pageable pageable);

    /** Property-scoped schedule detail lookup. */
    @Query("""
            select run from ScheduleRun run
            join fetch run.schedule schedule
            join fetch schedule.scene scene
            join fetch run.property property
            left join fetch run.sceneExecution sceneExecution
            where run.id = :id and run.property.id = :propertyId
              and schedule.property.id = :propertyId
              and scene.property.id = :propertyId
            """)
    Optional<ScheduleRun> findActivityByIdAndProperty(@Param("id") Long id,
                                                      @Param("propertyId") Long propertyId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<ScheduleRun> findByScheduleIdAndPlannedAt(Long scheduleId, Instant plannedAt);

    @Query("""
            select r from ScheduleRun r
            join fetch r.schedule s
            join fetch s.scene sc
            join fetch s.createdByUser actor
            left join fetch r.sceneExecution e
            where r.id = :id
            """)
    Optional<ScheduleRun> findForExecution(@Param("id") Long id);

    @Query("""
            select r from ScheduleRun r
            join fetch r.schedule s
            join fetch r.property p
            left join fetch r.sceneExecution e
            where r.id = :id
            """)
    Optional<ScheduleRun> findForOwner(@Param("id") Long id);

    @Query("""
            select r from ScheduleRun r
            join fetch r.schedule s
            join fetch s.scene sc
            join fetch s.createdByUser actor
            left join fetch r.sceneExecution e
            where r.status = :status
            order by r.id asc
            """)
    List<ScheduleRun> findWithExecutionByStatus(@Param("status") ScheduleRunStatus status);
}
