package com.casahost.backend.recommendations.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.recommendations.dto.RecommendationFeedbackResponse;
import com.casahost.backend.recommendations.entity.Recommendation;
import com.casahost.backend.recommendations.entity.RecommendationFeedbackEvent;
import com.casahost.backend.recommendations.entity.RecommendationFeedbackEventType;
import com.casahost.backend.recommendations.repository.RecommendationFeedbackEventRepository;
import com.casahost.backend.recommendations.repository.RecommendationRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.slf4j.MDC;

import java.time.Instant;
import java.util.List;

/**
 * Single write boundary for Owner feedback facts. It is deliberately separate
 * from Recommendation status so audit history cannot be reconstructed from a
 * mutable row after the fact.
 */
@Service
public class RecommendationFeedbackService {
    public static final String LABEL_POLICY_VERSION = "recommendation_feedback_label_policy_v1";

    private final RecommendationFeedbackEventRepository eventRepository;
    private final RecommendationRepository recommendationRepository;
    private final OwnerPropertyAccessService ownerPropertyAccessService;
    private final SecurityAuditService securityAuditService;
    private final RecommendationMetrics metrics;
    private final String dataEnvironment;

    @Autowired
    public RecommendationFeedbackService(
            RecommendationFeedbackEventRepository eventRepository,
            RecommendationRepository recommendationRepository,
            OwnerPropertyAccessService ownerPropertyAccessService,
            SecurityAuditService securityAuditService,
            RecommendationMetrics metrics,
            @Value("${casahost.ml.feedback.data-environment:UNKNOWN}") String dataEnvironment) {
        this.eventRepository = eventRepository;
        this.recommendationRepository = recommendationRepository;
        this.ownerPropertyAccessService = ownerPropertyAccessService;
        this.securityAuditService = securityAuditService;
        this.metrics = metrics;
        this.dataEnvironment = normalizeEnvironment(dataEnvironment);
    }

    /** Compatibility constructor retained for focused unit tests and frozen callers. */
    public RecommendationFeedbackService(
            RecommendationFeedbackEventRepository eventRepository,
            RecommendationRepository recommendationRepository,
            OwnerPropertyAccessService ownerPropertyAccessService,
            SecurityAuditService securityAuditService,
            String dataEnvironment) {
        this(eventRepository, recommendationRepository, ownerPropertyAccessService, securityAuditService,
                new RecommendationMetrics(), dataEnvironment);
    }

    @Transactional
    public RecommendationFeedbackResponse presented(Long userId, Long propertyId, Long recommendationId,
                                                    String presentationContextVersion, String correlationId) {
        Property property = ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        Recommendation recommendation = recommendationRepository.findForUpdate(recommendationId, propertyId)
                .orElseThrow(() -> notFound());
        RecommendationFeedbackEvent existing = eventRepository
                .findByRecommendationIdAndEventType(recommendationId, RecommendationFeedbackEventType.PRESENTED)
                .orElse(null);
        if (existing != null) {
            return toResponse(existing);
        }
        if (recommendation.getStatus() != com.casahost.backend.recommendations.entity.RecommendationStatus.GENERATED
                && recommendation.getStatus() != com.casahost.backend.recommendations.entity.RecommendationStatus.PRESENTED) {
            throw new CustomException("Recommendation is no longer available", HttpStatus.CONFLICT,
                    "RECOMMENDATION_NOT_PRESENTABLE");
        }
        Instant now = Instant.now();
        if (recommendation.getStatus() == com.casahost.backend.recommendations.entity.RecommendationStatus.GENERATED) {
            recommendation.setStatus(com.casahost.backend.recommendations.entity.RecommendationStatus.PRESENTED);
            recommendation.setPresentedAt(now);
            recommendationRepository.saveAndFlush(recommendation);
        }
        RecommendationFeedbackEvent event = append(recommendation, RecommendationFeedbackEventType.PRESENTED,
                now, presentationContextVersion, correlationId);
        metrics.presented();
        metrics.feedbackEvent(RecommendationFeedbackEventType.PRESENTED);
        securityAuditService.recordEvent("RECOMMENDATION_PRESENTED", userId, null, property.getTenantId(),
                null, null, correlationId, "SUCCESS", "recommendationId=" + recommendationId);
        return toResponse(event);
    }

    @Transactional(readOnly = true)
    public List<RecommendationFeedbackResponse> list(Long userId, Long propertyId, Long recommendationId) {
        ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        if (recommendationRepository.findByIdAndPropertyId(recommendationId, propertyId).isEmpty()) {
            throw notFound();
        }
        return eventRepository.findByRecommendationIdOrderByOccurredAtAsc(recommendationId)
                .stream().map(this::toResponse).toList();
    }

    /** Called only after the existing R9 Schedule handoff succeeds. */
    @Transactional
    public RecommendationFeedbackEvent recordAccepted(Recommendation recommendation, String correlationId) {
        RecommendationFeedbackEvent event = appendIfAbsent(recommendation, RecommendationFeedbackEventType.ACCEPTED,
                recommendation.getAcceptedAt() == null ? Instant.now() : recommendation.getAcceptedAt(),
                null, correlationId);
        return event;
    }

    /** Called after an explicit Owner dismissal has been committed. */
    @Transactional
    public RecommendationFeedbackEvent recordDismissed(Recommendation recommendation, String correlationId) {
        RecommendationFeedbackEvent event = appendIfAbsent(recommendation, RecommendationFeedbackEventType.DISMISSED,
                recommendation.getDismissedAt() == null ? Instant.now() : recommendation.getDismissedAt(),
                null, correlationId);
        return event;
    }

    /** System lifecycle fact; it is neutral and never a negative label. */
    @Transactional
    public RecommendationFeedbackEvent recordExpired(Recommendation recommendation, String correlationId) {
        RecommendationFeedbackEvent event = appendIfAbsent(recommendation, RecommendationFeedbackEventType.EXPIRED,
                Instant.now(), null, correlationId);
        metrics.expired();
        return event;
    }

    /** Reserved for explicit neutral observation flows; never inferred from inactivity. */
    @Transactional
    public RecommendationFeedbackEvent recordIgnored(Recommendation recommendation, String correlationId) {
        return appendIfAbsent(recommendation, RecommendationFeedbackEventType.IGNORED,
                Instant.now(), null, correlationId);
    }

    /** Reserved for recommendation replacement; supersession is not a rejection. */
    @Transactional
    public RecommendationFeedbackEvent recordSuperseded(Recommendation recommendation, String correlationId) {
        RecommendationFeedbackEvent event = appendIfAbsent(recommendation, RecommendationFeedbackEventType.SUPERSEDED,
                Instant.now(), null, correlationId);
        metrics.superseded();
        return event;
    }

    private RecommendationFeedbackEvent appendIfAbsent(Recommendation recommendation,
                                                       RecommendationFeedbackEventType type,
                                                       Instant occurredAt,
                                                       String presentationContextVersion,
                                                       String correlationId) {
        RecommendationFeedbackEvent existing = eventRepository
                .findByRecommendationIdAndEventType(recommendation.getId(), type)
                .orElse(null);
        if (existing != null) return existing;
        RecommendationFeedbackEvent created = append(recommendation, type, occurredAt,
                presentationContextVersion, correlationId);
        metrics.feedbackEvent(type);
        return created;
    }

    private RecommendationFeedbackEvent append(Recommendation recommendation,
                                               RecommendationFeedbackEventType type,
                                               Instant occurredAt,
                                               String presentationContextVersion,
                                               String correlationId) {
        Long propertyId = recommendation.getProperty().getId();
        RecommendationFeedbackEvent event = RecommendationFeedbackEvent.builder()
                .recommendationId(recommendation.getId())
                .propertyId(propertyId)
                .eventType(type)
                .occurredAt(occurredAt)
                .recommendationType(recommendation.getRecommendationType())
                .semanticFingerprint(recommendation.getRecommendationKey())
                .sourceModelFamily(recommendation.getSourceModelFamily())
                .sourceModelVersion(recommendation.getSourceModelVersion())
                .sourceFeatureVersion(recommendation.getSourceFeatureVersion())
                .sourceDecisionPolicyVersion(recommendation.getSourceDecisionPolicyVersion())
                .presentationContextVersion(trimToNull(presentationContextVersion))
                .correlationId(trimToNull(correlationId == null
                        ? MDC.get(com.casahost.backend.common.security.CorrelationIdFilter.MDC_CORRELATION_ID_KEY)
                        : correlationId))
                .dataEnvironment(dataEnvironment)
                .validationMode("LIVE")
                .build();
        return eventRepository.saveAndFlush(event);
    }

    private RecommendationFeedbackResponse toResponse(RecommendationFeedbackEvent event) {
        return new RecommendationFeedbackResponse(event.getId(), event.getRecommendationId(), event.getEventType(),
                event.getEventType().explicitLabel(), event.getOccurredAt(), event.getCreatedAt());
    }

    private CustomException notFound() {
        return new CustomException("Recommendation not found", HttpStatus.NOT_FOUND, "RECOMMENDATION_NOT_FOUND");
    }

    private String normalizeEnvironment(String raw) {
        String value = raw == null ? "UNKNOWN" : raw.trim().toUpperCase(java.util.Locale.ROOT);
        return switch (value) {
            case "PRODUCTION", "DEVELOPMENT", "TEST", "SIMULATION", "UNKNOWN" -> value;
            default -> "UNKNOWN";
        };
    }

    private String trimToNull(String value) {
        if (value == null || value.isBlank()) return null;
        return value.trim();
    }
}
