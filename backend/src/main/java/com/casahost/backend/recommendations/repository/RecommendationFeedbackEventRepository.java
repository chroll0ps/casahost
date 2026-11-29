package com.casahost.backend.recommendations.repository;

import com.casahost.backend.recommendations.entity.RecommendationFeedbackEvent;
import com.casahost.backend.recommendations.entity.RecommendationFeedbackEventType;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface RecommendationFeedbackEventRepository extends JpaRepository<RecommendationFeedbackEvent, Long> {
    Optional<RecommendationFeedbackEvent> findByRecommendationIdAndEventType(
            Long recommendationId, RecommendationFeedbackEventType eventType);

    List<RecommendationFeedbackEvent> findByRecommendationIdOrderByOccurredAtAsc(Long recommendationId);

    List<RecommendationFeedbackEvent> findByPropertyIdOrderByOccurredAtAsc(Long propertyId);

    boolean existsByRecommendationIdAndEventType(Long recommendationId, RecommendationFeedbackEventType eventType);

    long countByPropertyIdAndEventType(Long propertyId, RecommendationFeedbackEventType eventType);
}
