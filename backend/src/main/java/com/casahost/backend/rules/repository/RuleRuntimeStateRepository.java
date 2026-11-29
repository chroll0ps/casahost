package com.casahost.backend.rules.repository;

import com.casahost.backend.rules.entity.RuleRuntimeState;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface RuleRuntimeStateRepository extends JpaRepository<RuleRuntimeState, Long> {
    Optional<RuleRuntimeState> findByRuleId(Long ruleId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select s from RuleRuntimeState s
            join fetch s.rule r
            where r.id = :ruleId
            """)
    Optional<RuleRuntimeState> findByRuleIdForUpdate(@Param("ruleId") Long ruleId);
}
