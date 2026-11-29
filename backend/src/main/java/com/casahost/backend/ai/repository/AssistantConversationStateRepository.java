package com.casahost.backend.ai.repository;

import com.casahost.backend.ai.entity.AssistantConversationState;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;
import java.util.UUID;
import java.time.Instant;

public interface AssistantConversationStateRepository extends JpaRepository<AssistantConversationState, UUID> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from AssistantConversationState c where c.id = :id")
    Optional<AssistantConversationState> findByIdForUpdate(@Param("id") UUID id);

    Optional<AssistantConversationState> findByIdAndOwnerIdAndPropertyId(UUID id, Long ownerId, Long propertyId);
    long deleteByUpdatedAtBefore(Instant cutoff);
}
