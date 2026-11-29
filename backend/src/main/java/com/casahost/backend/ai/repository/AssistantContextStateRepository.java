package com.casahost.backend.ai.repository;

import com.casahost.backend.ai.entity.AssistantContextState;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface AssistantContextStateRepository extends JpaRepository<AssistantContextState, UUID> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from AssistantContextState c where c.id = :id")
    java.util.Optional<AssistantContextState> findByIdForUpdate(@Param("id") UUID id);

    List<AssistantContextState> findTop500ByExpiresAtBeforeOrderByExpiresAtAsc(Instant cutoff);
    long deleteByExpiresAtBefore(Instant cutoff);
    long deleteByOwnerId(Long ownerId);
}
