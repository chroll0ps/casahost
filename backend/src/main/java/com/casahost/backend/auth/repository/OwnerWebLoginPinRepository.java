package com.casahost.backend.auth.repository;

import com.casahost.backend.auth.entity.OwnerWebLoginPin;
import com.casahost.backend.auth.entity.OwnerWebLoginPinStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface OwnerWebLoginPinRepository extends JpaRepository<OwnerWebLoginPin, Long> {
    List<OwnerWebLoginPin> findByUserId(Long userId);
    Optional<OwnerWebLoginPin> findFirstByUserIdOrderByCreatedAtDesc(Long userId);
    void deleteByUserId(Long userId);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update OwnerWebLoginPin p set p.attempts = p.attempts + 1 " +
            "where p.id = :id and p.status = :status and p.expiresAt > :now and p.attempts < p.maxAttempts")
    int incrementAttemptsIfAvailable(@Param("id") Long id,
                                     @Param("status") OwnerWebLoginPinStatus status,
                                     @Param("now") LocalDateTime now);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update OwnerWebLoginPin p set p.status = :next " +
            "where p.id = :id and p.status = :expected and p.attempts >= p.maxAttempts")
    int exhaustIfLimitReached(@Param("id") Long id,
                              @Param("expected") OwnerWebLoginPinStatus expected,
                              @Param("next") OwnerWebLoginPinStatus next);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update OwnerWebLoginPin p set p.status = :next, p.consumedAt = :consumedAt " +
            "where p.id = :id and p.status = :expected and p.expiresAt > :now and p.attempts < p.maxAttempts")
    int consumeIfAvailable(@Param("id") Long id,
                           @Param("expected") OwnerWebLoginPinStatus expected,
                           @Param("next") OwnerWebLoginPinStatus next,
                           @Param("consumedAt") LocalDateTime consumedAt,
                           @Param("now") LocalDateTime now);
}
