package com.casahost.backend.recommendations.repository;

import com.casahost.backend.recommendations.entity.Recommendation;
import com.casahost.backend.recommendations.entity.RecommendationStatus;
import com.casahost.backend.recommendations.entity.RecommendationType;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface RecommendationRepository extends JpaRepository<Recommendation, Long> {
    List<Recommendation> findByPropertyIdAndStatusInOrderByGeneratedAtDesc(Long propertyId,
                                                                             Collection<RecommendationStatus> statuses,
                                                                             Pageable pageable);

    List<Recommendation> findByPropertyIdAndRecommendationTypeAndStatusInOrderByGeneratedAtDesc(
            Long propertyId, RecommendationType recommendationType,
            Collection<RecommendationStatus> statuses, Pageable pageable);

    Optional<Recommendation> findByIdAndPropertyId(Long id, Long propertyId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from Recommendation r join fetch r.property where r.id = :id and r.property.id = :propertyId")
    Optional<Recommendation> findForUpdate(@Param("id") Long id, @Param("propertyId") Long propertyId);

    Optional<Recommendation> findFirstByPropertyIdAndRecommendationTypeAndRecommendationKeyAndStatusIn(
            Long propertyId, RecommendationType type, String recommendationKey, Collection<RecommendationStatus> statuses);

    @Query("select r from Recommendation r where r.status in :statuses and r.expiresAt is not null and r.expiresAt <= :now")
    List<Recommendation> findExpired(@Param("statuses") Collection<RecommendationStatus> statuses, @Param("now") Instant now);
}
