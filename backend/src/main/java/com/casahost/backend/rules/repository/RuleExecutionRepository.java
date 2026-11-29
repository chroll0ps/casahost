package com.casahost.backend.rules.repository;

import com.casahost.backend.rules.entity.RuleExecution;
import com.casahost.backend.rules.entity.RuleExecutionStatus;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.time.Instant;

public interface RuleExecutionRepository extends JpaRepository<RuleExecution, Long>,
        org.springframework.data.jpa.repository.JpaSpecificationExecutor<RuleExecution> {

    /** Bounded automation execution candidates for the unified Activity feed. */
    @Query("""
            select execution from RuleExecution execution
            join fetch execution.rule rule
            join fetch rule.scene scene
            join fetch execution.property property
            left join fetch execution.sceneExecution sceneExecution
            where execution.property.id = :propertyId
              and rule.property.id = :propertyId
              and scene.property.id = :propertyId
              and (
                    execution.triggeredAt < :cursorTime
                    or (execution.triggeredAt = :cursorTime
                        and (:cursorRank > 3 or (:cursorRank = 3 and execution.id < :cursorId)))
                  )
            order by execution.triggeredAt desc, execution.id desc
            """)
    java.util.List<RuleExecution> findActivityCandidates(@Param("propertyId") Long propertyId,
                                                         @Param("cursorTime") Instant cursorTime,
                                                         @Param("cursorRank") Integer cursorRank,
                                                         @Param("cursorId") Long cursorId,
                                                         org.springframework.data.domain.Pageable pageable);

    /** Property-scoped automation detail lookup. */
    @Query("""
            select execution from RuleExecution execution
            join fetch execution.rule rule
            join fetch rule.scene scene
            join fetch execution.property property
            left join fetch execution.sceneExecution sceneExecution
            where execution.id = :id and execution.property.id = :propertyId
              and rule.property.id = :propertyId
              and scene.property.id = :propertyId
            """)
    Optional<RuleExecution> findActivityByIdAndProperty(@Param("id") Long id,
                                                        @Param("propertyId") Long propertyId);

    /** Owner history queries need the safe display relations in one read-only transaction. */
    @Override
    @EntityGraph(attributePaths = {"rule", "rule.scene", "property", "sceneExecution"})
    Page<RuleExecution> findAll(Specification<RuleExecution> specification, Pageable pageable);

    Optional<RuleExecution> findByIdempotencyKey(String idempotencyKey);

    List<RuleExecution> findByStatusIn(Collection<RuleExecutionStatus> statuses);

    /** Loads the relations needed by restart reconciliation before its short transaction closes. */
    @EntityGraph(attributePaths = {"rule", "property", "sceneExecution"})
    Optional<RuleExecution> findWithRelationsById(Long id);
}
