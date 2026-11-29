package com.casahost.backend.recommendations;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.recommendations.entity.Recommendation;
import com.casahost.backend.recommendations.entity.RecommendationFeedbackEvent;
import com.casahost.backend.recommendations.entity.RecommendationFeedbackEventType;
import com.casahost.backend.recommendations.entity.RecommendationStatus;
import com.casahost.backend.recommendations.entity.RecommendationType;
import com.casahost.backend.recommendations.repository.RecommendationFeedbackEventRepository;
import com.casahost.backend.recommendations.repository.RecommendationRepository;
import com.casahost.backend.recommendations.service.RecommendationFeedbackService;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class RecommendationFeedbackServiceTest {
    @Test
    void presentedAcknowledgementIsIdempotentAndLabeledNeutral() {
        RecommendationFeedbackEventRepository events = mock(RecommendationFeedbackEventRepository.class);
        RecommendationRepository recommendations = mock(RecommendationRepository.class);
        OwnerPropertyAccessService access = mock(OwnerPropertyAccessService.class);
        Property property = new Property();
        property.setId(42L);
        when(access.getAuthorizedPropertyForOwner(7L, 42L)).thenReturn(property);
        Recommendation recommendation = recommendation(property);
        when(recommendations.findForUpdate(9L, 42L)).thenReturn(Optional.of(recommendation));
        when(events.findByRecommendationIdAndEventType(9L, RecommendationFeedbackEventType.PRESENTED))
                .thenReturn(Optional.empty());
        when(events.saveAndFlush(any())).thenAnswer(invocation -> {
            RecommendationFeedbackEvent event = invocation.getArgument(0);
            return RecommendationFeedbackEvent.builder()
                    .id(1L).recommendationId(event.getRecommendationId()).propertyId(event.getPropertyId())
                    .eventType(event.getEventType()).occurredAt(event.getOccurredAt())
                    .recommendationType(event.getRecommendationType()).semanticFingerprint(event.getSemanticFingerprint())
                    .sourceModelFamily(event.getSourceModelFamily()).sourceModelVersion(event.getSourceModelVersion())
                    .dataEnvironment(event.getDataEnvironment()).validationMode(event.getValidationMode())
                    .createdAt(Instant.now()).build();
        });

        RecommendationFeedbackService service = new RecommendationFeedbackService(
                events, recommendations, access, mock(SecurityAuditService.class), "UNKNOWN");
        var response = service.presented(7L, 42L, 9L, "owner_web_v1", "corr-1");

        assertEquals(RecommendationFeedbackEventType.PRESENTED, response.eventType());
        assertEquals("UNLABELED", response.explicitLabel().name());
        assertEquals(RecommendationStatus.PRESENTED, recommendation.getStatus());
        verify(events, times(1)).saveAndFlush(any());
    }

    private Recommendation recommendation(Property property) {
        return Recommendation.builder()
                .id(9L).property(property).recommendationKey("semantic-a")
                .recommendationType(RecommendationType.SCHEDULE_OPPORTUNITY)
                .sourceModelFamily("family-v1").sourceModelVersion("model-v1")
                .status(RecommendationStatus.GENERATED).generatedAt(Instant.now())
                .titleKey("recommendation.schedule_opportunity").structuredExplanation("{}")
                .build();
    }
}
