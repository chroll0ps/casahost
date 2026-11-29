package com.casahost.backend.scenes.repository;

import com.casahost.backend.scenes.entity.SceneExecution;
import org.springframework.data.domain.Page;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;
import java.time.Instant;
import java.util.List;

public interface SceneExecutionRepository extends JpaRepository<SceneExecution, Long> {

    /** Bounded standalone MANUAL Scene candidates for the unified Activity feed. */
    @Query("""
            select execution from SceneExecution execution
            join fetch execution.scene scene
            join fetch execution.property property
            join fetch execution.requestedBy actor
            where execution.property.id = :propertyId
              and scene.property.id = :propertyId
              and execution.originType = com.casahost.backend.automation.AutomationOriginType.MANUAL
              and execution.originScheduleRunId is null
              and execution.originRuleExecutionId is null
              and (
                    execution.requestedAt < :cursorTime
                    or (execution.requestedAt = :cursorTime
                        and (:cursorRank > 2 or (:cursorRank = 2 and execution.id < :cursorId)))
                  )
            order by execution.requestedAt desc, execution.id desc
            """)
    List<SceneExecution> findActivityCandidates(@Param("propertyId") Long propertyId,
                                                @Param("cursorTime") Instant cursorTime,
                                                @Param("cursorRank") Integer cursorRank,
                                                @Param("cursorId") Long cursorId,
                                                org.springframework.data.domain.Pageable pageable);

    /** Property-scoped detail lookup; the route property is part of the query. */
    @Query("""
            select execution from SceneExecution execution
            join fetch execution.scene scene
            join fetch execution.property property
            join fetch execution.requestedBy actor
            where execution.id = :id and execution.property.id = :propertyId
            """)
    Optional<SceneExecution> findActivityByIdAndProperty(@Param("id") Long id,
                                                         @Param("propertyId") Long propertyId);

    @Query(value = """
            select e from SceneExecution e
            join fetch e.scene s
            join fetch e.property p
            join fetch e.requestedBy u
            where e.property.id in :propertyIds
              and (:propertyId is null or e.property.id = :propertyId)
              and (:sceneId is null or e.scene.id = :sceneId)
              and (:status is null or e.status = :status)
            order by e.requestedAt desc, e.id desc
            """,
            countQuery = """
            select count(e) from SceneExecution e
            where e.property.id in :propertyIds
              and (:propertyId is null or e.property.id = :propertyId)
              and (:sceneId is null or e.scene.id = :sceneId)
              and (:status is null or e.status = :status)
            """)
    Page<SceneExecution> findVisibleHistory(@Param("propertyIds") java.util.Collection<Long> propertyIds,
                                            @Param("propertyId") Long propertyId,
                                            @Param("sceneId") Long sceneId,
                                            @Param("status") String status,
                                            Pageable pageable);

    @Query("""
            select e from SceneExecution e
            where e.scene.id = :sceneId
              and e.requestedBy.id = :userId
              and e.idempotencyKey = :idempotencyKey
            """)
    Optional<SceneExecution> findBySceneAndRequesterAndIdempotencyKey(
            @Param("sceneId") Long sceneId,
            @Param("userId") Long userId,
            @Param("idempotencyKey") String idempotencyKey);
}
