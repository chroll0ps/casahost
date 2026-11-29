package com.casahost.backend.ai.repository;

import com.casahost.backend.ai.entity.AssistantMutationState;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AssistantMutationStateRepository extends JpaRepository<AssistantMutationState, UUID> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select m from AssistantMutationState m where m.id = :id")
    Optional<AssistantMutationState> findByIdForUpdate(@Param("id") UUID id);

    @Query("select m from AssistantMutationState m where m.id = :id and m.ownerId = :owner and m.propertyId = :property and m.contextId = :context")
    Optional<AssistantMutationState> findScoped(@Param("id") UUID id, @Param("owner") Long owner,
                                                 @Param("property") Long property, @Param("context") UUID context);

    Optional<AssistantMutationState> findByIdempotencyKey(String idempotencyKey);
    @Query("select m from AssistantMutationState m where m.id = :id and m.ownerId = :owner and m.propertyId = :property")
    Optional<AssistantMutationState> findScopedWithoutContext(@Param("id") UUID id, @Param("owner") Long owner, @Param("property") Long property);
    Optional<AssistantMutationState> findTopByConversationIdAndOwnerIdAndPropertyIdOrderByCreatedAtDesc(UUID conversationId, Long ownerId, Long propertyId);
    List<AssistantMutationState> findTop100ByKindAndOwnerIdAndPropertyIdAndContextIdOrderByCreatedAtDesc(
            String kind, Long ownerId, Long propertyId, UUID contextId);
    List<AssistantMutationState> findTop500ByExpiresAtBeforeOrderByExpiresAtAsc(Instant cutoff);
    long deleteByExpiresAtBeforeAndStatusIn(Instant cutoff, List<String> statuses);
    long deleteByUpdatedAtBeforeAndStatusIn(Instant cutoff, List<String> statuses);
}
