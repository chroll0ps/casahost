package com.casahost.backend.recommendations.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.ml.gateway.MlContracts;
import com.casahost.backend.ml.gateway.MlGateway;
import com.casahost.backend.ml.gateway.MlGatewayException;
import com.casahost.backend.ml.gateway.MlPseudonymizer;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.rooms.repository.RoomRepository;
import com.casahost.backend.recommendations.dto.AcceptRecommendationRequest;
import com.casahost.backend.recommendations.dto.RecommendationResponse;
import com.casahost.backend.recommendations.entity.Recommendation;
import com.casahost.backend.recommendations.entity.RecommendationStatus;
import com.casahost.backend.recommendations.entity.RecommendationType;
import com.casahost.backend.recommendations.repository.RecommendationRepository;
import com.casahost.backend.schedules.dto.CreateScheduleRequest;
import com.casahost.backend.schedules.entity.Schedule;
import com.casahost.backend.schedules.service.ScheduleService;
import com.casahost.backend.schedules.repository.ScheduleRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.LocalTime;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.LinkedHashMap;
import java.util.HexFormat;

@Service
public class RecommendationService {
    private static final Set<RecommendationStatus> ACTIVE = Set.of(
            RecommendationStatus.GENERATED, RecommendationStatus.PRESENTED);

    private final RecommendationRepository recommendationRepository;
    private final OwnerPropertyAccessService ownerPropertyAccessService;
    private final ControllableDeviceRepository deviceRepository;
    private final RoomRepository roomRepository;
    private final ScheduleRepository scheduleRepository;
    private final ScheduleService scheduleService;
    private final MlGateway mlGateway;
    private final MlPseudonymizer pseudonymizer;
    private final ObjectMapper objectMapper;
    private final DeviceSseEmitterService sseEmitterService;
    private final RecommendationMetrics metrics;
    private final SecurityAuditService securityAuditService;
    /** Setter-injected to preserve the frozen R9 constructor contract for existing callers/tests. */
    private RecommendationFeedbackService feedbackService;

    public RecommendationService(RecommendationRepository recommendationRepository,
                                 OwnerPropertyAccessService ownerPropertyAccessService,
                                 ControllableDeviceRepository deviceRepository,
                                 RoomRepository roomRepository,
                                 ScheduleRepository scheduleRepository,
                                 ScheduleService scheduleService,
                                 MlGateway mlGateway,
                                 MlPseudonymizer pseudonymizer,
                                 ObjectMapper objectMapper,
                                 DeviceSseEmitterService sseEmitterService,
                                 RecommendationMetrics metrics,
                                 SecurityAuditService securityAuditService) {
        this.recommendationRepository = recommendationRepository;
        this.ownerPropertyAccessService = ownerPropertyAccessService;
        this.deviceRepository = deviceRepository;
        this.roomRepository = roomRepository;
        this.scheduleRepository = scheduleRepository;
        this.scheduleService = scheduleService;
        this.mlGateway = mlGateway;
        this.pseudonymizer = pseudonymizer;
        this.objectMapper = objectMapper;
        this.sseEmitterService = sseEmitterService;
        this.metrics = metrics;
        this.securityAuditService = securityAuditService;
    }

    @Autowired
    public void setFeedbackService(RecommendationFeedbackService feedbackService) {
        this.feedbackService = feedbackService;
    }

    @Transactional(readOnly = true)
    public List<RecommendationResponse> list(Long userId, Long propertyId, RecommendationType type,
                                             RecommendationStatus status, int limit) {
        Property property = ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        Collection<RecommendationStatus> statuses = status == null ? ACTIVE : List.of(status);
        List<Recommendation> rows = type == null
                ? recommendationRepository.findByPropertyIdAndStatusInOrderByGeneratedAtDesc(
                    property.getId(), statuses, org.springframework.data.domain.PageRequest.of(0, boundedLimit(limit)))
                : recommendationRepository.findByPropertyIdAndRecommendationTypeAndStatusInOrderByGeneratedAtDesc(
                    property.getId(), type, statuses, org.springframework.data.domain.PageRequest.of(0, boundedLimit(limit)));
        return rows
                .stream().map(this::toResponse).toList();
    }

    @Transactional(readOnly = true)
    public RecommendationResponse get(Long userId, Long propertyId, Long recommendationId) {
        ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        Recommendation recommendation = recommendationRepository.findByIdAndPropertyId(recommendationId, propertyId)
                .orElseThrow(() -> notFound("Recommendation not found", "RECOMMENDATION_NOT_FOUND"));
        return toResponse(recommendation);
    }

    /** Called by a future bounded job; never changes PRESENTED into DISMISSED. */
    @Transactional
    public int expireDue() {
        List<Recommendation> expired = recommendationRepository.findExpired(ACTIVE, Instant.now());
        expired.forEach(item -> item.setStatus(RecommendationStatus.EXPIRED));
        if (!expired.isEmpty()) {
            recommendationRepository.saveAll(expired);
            if (feedbackService != null) {
                expired.forEach(item -> feedbackService.recordExpired(item, null));
            }
        }
        return expired.size();
    }

    @Transactional
    public RecommendationResponse dismiss(Long userId, Long propertyId, Long recommendationId) {
        Property property = ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        Recommendation recommendation = recommendationRepository.findForUpdate(recommendationId, propertyId)
                .orElseThrow(() -> notFound("Recommendation not found", "RECOMMENDATION_NOT_FOUND"));
        if (recommendation.getStatus() == RecommendationStatus.DISMISSED) {
            if (feedbackService != null) feedbackService.recordDismissed(recommendation, null);
            return toResponse(recommendation);
        }
        if (recommendation.getStatus() != RecommendationStatus.GENERATED
                && recommendation.getStatus() != RecommendationStatus.PRESENTED) {
            throw conflict("Recommendation is no longer available", "RECOMMENDATION_NOT_ACTIONABLE");
        }
        recommendation.setStatus(RecommendationStatus.DISMISSED);
        recommendation.setDismissedAt(Instant.now());
        metrics.dismissed();
        securityAuditService.recordEvent("RECOMMENDATION_DISMISSED", userId, null, property.getTenantId(), null, null,
                null, "SUCCESS", "recommendationId=" + recommendationId + ";propertyId=" + propertyId);
        Recommendation saved = recommendationRepository.saveAndFlush(recommendation);
        if (feedbackService != null) feedbackService.recordDismissed(saved, null);
        return toResponse(saved);
    }

    @Transactional
    public RecommendationResponse accept(Long userId, Long propertyId, Long recommendationId,
                                         AcceptRecommendationRequest request) {
        Property property = ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        Recommendation recommendation = recommendationRepository.findForUpdate(recommendationId, propertyId)
                .orElseThrow(() -> notFound("Recommendation not found", "RECOMMENDATION_NOT_FOUND"));
        if (recommendation.getStatus() == RecommendationStatus.ACCEPTED) {
            if (feedbackService != null) feedbackService.recordAccepted(recommendation, null);
            return toResponse(recommendation);
        }
        if (recommendation.getStatus() != RecommendationStatus.GENERATED
                && recommendation.getStatus() != RecommendationStatus.PRESENTED) {
            throw conflict("Recommendation is no longer available", "RECOMMENDATION_NOT_ACTIONABLE");
        }
        if (recommendation.getExpiresAt() != null && recommendation.getExpiresAt().isBefore(Instant.now())) {
            recommendation.setStatus(RecommendationStatus.EXPIRED);
            recommendationRepository.saveAndFlush(recommendation);
            if (feedbackService != null) feedbackService.recordExpired(recommendation, null);
            throw conflict("Recommendation has expired", "RECOMMENDATION_EXPIRED");
        }
        validateTargetScope(recommendation, property.getId());
        if (equivalentScheduleExists(property.getId(), request)) {
            throw conflict("An equivalent schedule already exists", "RECOMMENDATION_ALREADY_AUTOMATED");
        }

        CreateScheduleRequest scheduleRequest = new CreateScheduleRequest(
                property.getId(), request.sceneId(), request.name(), null, null, true,
                request.timezone(), request.recurrenceType(), request.localTime(),
                request.startDate(), request.endDate(), request.daysOfWeek() == null ? List.of() : request.daysOfWeek());
        var schedule = scheduleService.create(userId, scheduleRequest);
        recommendation.setStatus(RecommendationStatus.ACCEPTED);
        recommendation.setAcceptedAt(Instant.now());
        recommendation.setScheduleId(schedule.getId());
        Recommendation saved = recommendationRepository.saveAndFlush(recommendation);
        if (feedbackService != null) feedbackService.recordAccepted(saved, null);
        metrics.accepted();
        securityAuditService.recordEvent("RECOMMENDATION_ACCEPTED", userId, null, property.getTenantId(), null, null,
                null, "SUCCESS", "recommendationId=" + recommendationId + ";scheduleCreated=true");
        sseEmitterService.emitSceneEvent(property.getId(), "RECOMMENDATION_UPDATED", toResponse(saved));
        return toResponse(saved);
    }

    /**
     * Internal generation boundary. Callers must already have authoritative
     * candidate data and real IDs; no HTTP endpoint exposes this method.
     */
    @Transactional
    public GenerationResult generateScheduleOpportunity(Long ownerId, Long propertyId, Long deviceId, Long roomId,
                                                        MlContracts.ScheduleCandidate candidate,
                                                        String correlationId) {
        Property property = ownerPropertyAccessService.getAuthorizedPropertyForOwner(
                ownerId, propertyId);
        if (candidate == null || !Objects.equals(candidate.propertyIdPseudo(), pseudonymizer.property(propertyId))) {
            metrics.suppressed();
            return new GenerationResult(null, "ABSTAIN", "PROPERTY_SCOPE_MISMATCH");
        }
        if (!"ELIGIBLE".equalsIgnoreCase(candidate.eligibilityState())) {
            metrics.suppressed();
            return new GenerationResult(null, "ABSTAIN", "CANDIDATE_NOT_ELIGIBLE");
        }
        if (property.getTimezone() == null || property.getTimezone().isBlank()) {
            metrics.suppressed();
            return new GenerationResult(null, "ABSTAIN", "PROPERTY_TIMEZONE_UNAVAILABLE");
        }
        if (!property.getTimezone().equals(candidate.propertyTimezone())) {
            metrics.suppressed();
            return new GenerationResult(null, "ABSTAIN", "PROPERTY_TIMEZONE_MISMATCH");
        }
        if (deviceId == null) {
            metrics.suppressed();
            return new GenerationResult(null, "ABSTAIN", "TARGET_UNAVAILABLE");
        }
        ControllableDevice device = deviceRepository.findByIdAndPropertyId(deviceId, propertyId).orElse(null);
        if (device == null) {
            metrics.suppressed();
            return new GenerationResult(null, "ABSTAIN", "DEVICE_SCOPE_MISMATCH");
        }
        if (roomId != null && roomRepository.findByIdAndPropertyId(roomId, propertyId).isEmpty()) {
            metrics.suppressed();
            return new GenerationResult(null, "ABSTAIN", "ROOM_SCOPE_MISMATCH");
        }
        if (roomId != null && candidate.roomIdPseudo() != null
                && !candidate.roomIdPseudo().equals(pseudonymizer.room(roomId))) {
            metrics.suppressed();
            return new GenerationResult(null, "ABSTAIN", "ROOM_SCOPE_MISMATCH");
        }
        if (device != null && candidate.deviceIdPseudo() != null
                && !candidate.deviceIdPseudo().equals(pseudonymizer.device(device.getId()))) {
            metrics.suppressed();
            return new GenerationResult(null, "ABSTAIN", "DEVICE_SCOPE_MISMATCH");
        }
        if (device != null && !supportedCapability(device, candidate.capability())) {
            metrics.suppressed();
            return new GenerationResult(null, "ABSTAIN", "UNSUPPORTED_CAPABILITY");
        }
        String key = semanticKey(propertyId, deviceId, candidate);
        if (recommendationRepository.findFirstByPropertyIdAndRecommendationTypeAndRecommendationKeyAndStatusIn(
                propertyId, RecommendationType.SCHEDULE_OPPORTUNITY, key, ACTIVE).isPresent()) {
            metrics.suppressed();
            return new GenerationResult(null, "SUPPRESSED", "ACTIVE_RECOMMENDATION_EXISTS");
        }
        boolean equivalentSchedule = hasEquivalentScheduleFromCandidate(propertyId, candidate);
        if (equivalentSchedule) {
            metrics.suppressed();
            return new GenerationResult(null, "SUPPRESSED", "ALREADY_AUTOMATED");
        }
        MlContracts.ScheduleOpportunityResponse response;
        try {
            response = mlGateway.getScheduleOpportunity(pseudonymizer.property(propertyId),
                    new MlContracts.ScheduleOpportunityRequest(candidate, equivalentSchedule, false, false), correlationId);
        } catch (MlGatewayException ex) {
            metrics.gatewayFailure();
            metrics.suppressed();
            return new GenerationResult(null, "UNAVAILABLE", "ML_SERVICE_UNAVAILABLE");
        }
        if (response == null || !"READY".equalsIgnoreCase(response.status())
                || response.recommendations() == null || response.recommendations().isEmpty()) {
            metrics.suppressed();
            return new GenerationResult(null, response == null ? "ABSTAIN" : response.status(),
                    response == null ? "EMPTY_RESPONSE" : response.reason());
        }
        MlContracts.ScheduleOpportunityPrediction prediction = response.recommendations().get(0);
        if (!Objects.equals(response.propertyIdPseudo(), pseudonymizer.property(propertyId))
                || (prediction.propertyIdPseudo() != null && !prediction.propertyIdPseudo().equals(pseudonymizer.property(propertyId)))) {
            metrics.suppressed();
            return new GenerationResult(null, "ABSTAIN", "PROPERTY_SCOPE_MISMATCH");
        }
        if (prediction.deviceIdPseudo() != null && candidate.deviceIdPseudo() != null
                && !prediction.deviceIdPseudo().equals(candidate.deviceIdPseudo())) {
            metrics.suppressed();
            return new GenerationResult(null, "ABSTAIN", "DEVICE_SCOPE_MISMATCH");
        }
        MlContracts.PersonalizedDecisionResponse decision;
        try {
            decision = mlGateway.evaluatePersonalizedDecision(pseudonymizer.property(propertyId),
                    decisionRequest(candidate, prediction, equivalentSchedule), correlationId);
        } catch (MlGatewayException ex) {
            metrics.gatewayFailure();
            metrics.suppressed();
            return new GenerationResult(null, "UNAVAILABLE", "ML_DECISION_UNAVAILABLE");
        }
        if (decision == null || decision.result() == null
                || !"RECOMMEND".equalsIgnoreCase(decision.result().decision())) {
            metrics.suppressed();
            return new GenerationResult(null, "ABSTAIN",
                    decision == null || decision.result() == null ? "DECISION_EMPTY" : decision.result().abstentionReason());
        }
        Recommendation entity = Recommendation.builder()
                .property(property)
                .recommendationKey(key)
                .recommendationType(RecommendationType.SCHEDULE_OPPORTUNITY)
                .sourceType("INTERNAL_ML_GATEWAY")
                .sourceModelFamily("PER_PROPERTY_SCHEDULE_OPPORTUNITY")
                .sourceModelVersion(valueOrUnknown(prediction.modelVersion()))
                .sourceFeatureVersion(prediction.featureVersion())
                .sourceDecisionPolicyVersion("SPRING_R9_V1")
                .deviceId(deviceId)
                .roomId(roomId)
                .capability(valueOrNull(prediction.capability(), candidate.capability()))
                .normalizedAction(valueOrNull(prediction.normalizedAction(), candidate.normalizedAction()))
                .normalizedValue(valueOrNull(prediction.normalizedValue(), candidate.normalizedValue()))
                .suggestedLocalTime(valueOrNull(prediction.representativeLocalTime(), candidate.representativeLocalTime()))
                .titleKey("recommendation.schedule_opportunity")
                .structuredExplanation(writeExplanation(safeExplanation(prediction.explanationFactors())))
                .status(RecommendationStatus.GENERATED)
                .generatedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(30L * 24L * 60L * 60L))
                .build();
        Recommendation saved = recommendationRepository.saveAndFlush(entity);
        metrics.generated();
        sseEmitterService.emitSceneEvent(propertyId, "RECOMMENDATION_CREATED", toResponse(saved));
        return new GenerationResult(toResponse(saved), "READY", null);
    }

    private MlContracts.PersonalizedDecisionRequest decisionRequest(
            MlContracts.ScheduleCandidate candidate,
            MlContracts.ScheduleOpportunityPrediction prediction,
            boolean equivalentSchedule) {
        return new MlContracts.PersonalizedDecisionRequest(
                "SCHEDULE_OPPORTUNITY",
                Map.of("candidate_id", valueOrNull(prediction.candidateId(), valueOrNull(candidate.candidateId(), "")),
                        "capability", valueOrNull(prediction.capability(), valueOrNull(candidate.capability(), "")),
                        "normalized_action", valueOrNull(prediction.normalizedAction(), valueOrNull(candidate.normalizedAction(), "")),
                        "normalized_value", valueOrNull(prediction.normalizedValue(), valueOrNull(candidate.normalizedValue(), ""))),
                "INTERNAL_ML_GATEWAY", "PER_PROPERTY_SCHEDULE_OPPORTUNITY",
                valueOrUnknown(prediction.modelVersion()), "READY", prediction.featureVersion(),
                "VALIDATED_ROUTINE", true, equivalentSchedule, false, false, null,
                Map.of(), "READY", true, true);
    }

    private boolean hasEquivalentScheduleFromCandidate(Long propertyId, MlContracts.ScheduleCandidate candidate) {
        if (candidate == null || candidate.representativeLocalTime() == null || candidate.propertyTimezone() == null) return false;
        LocalTime time;
        try { time = LocalTime.parse(candidate.representativeLocalTime()); }
        catch (RuntimeException ignored) { return false; }
        List<Schedule> schedules = scheduleRepository.findVisible(List.of(propertyId), propertyId, true);
        return schedules.stream().anyMatch(schedule -> Objects.equals(schedule.getTimezone(), candidate.propertyTimezone())
                && Objects.equals(schedule.getLocalTime(), time));
    }

    private boolean equivalentScheduleExists(Long propertyId, AcceptRecommendationRequest request) {
        List<Schedule> schedules = scheduleRepository.findVisible(List.of(propertyId), propertyId, true);
        return schedules.stream().anyMatch(schedule -> Objects.equals(schedule.getTimezone(), request.timezone())
                && Objects.equals(schedule.getLocalTime(), request.localTime())
                && (request.sceneId() == null || Objects.equals(schedule.getScene().getId(), request.sceneId())));
    }

    private void validateTargetScope(Recommendation recommendation, Long propertyId) {
        if (recommendation.getDeviceId() != null
                && deviceRepository.findByIdAndPropertyId(recommendation.getDeviceId(), propertyId).isEmpty()) {
            throw conflict("Recommendation target is no longer available", "RECOMMENDATION_TARGET_UNAVAILABLE");
        }
    }

    private boolean supportedCapability(ControllableDevice device, String capability) {
        if (capability == null || capability.isBlank()) return false;
        try {
            CapabilityCode code = CapabilityCode.valueOf(capability.trim().toUpperCase(java.util.Locale.ROOT));
            return device.getCapabilities() != null && device.getCapabilities().stream()
                    .anyMatch(item -> item != null && item.getCapabilityCode() == code);
        } catch (IllegalArgumentException ignored) {
            return false;
        }
    }

    private String semanticKey(Long propertyId, Long deviceId, MlContracts.ScheduleCandidate candidate) {
        String raw = propertyId + "|" + deviceId + "|" + valueOrNull(candidate.capability(), "") + "|"
                + valueOrNull(candidate.normalizedAction(), "") + "|" + valueOrNull(candidate.normalizedValue(), "")
                + "|" + valueOrNull(candidate.representativeLocalTime(), "");
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8))); }
        catch (Exception ex) { throw new IllegalStateException("Unable to derive recommendation key", ex); }
    }

    private RecommendationResponse toResponse(Recommendation recommendation) {
        return new RecommendationResponse(recommendation.getId(), recommendation.getRecommendationType(),
                recommendation.getTitleKey(), recommendation.getDeviceId(), recommendation.getRoomId(),
                recommendation.getCapability(), recommendation.getNormalizedAction(), recommendation.getNormalizedValue(),
                recommendation.getSuggestedLocalTime(), readExplanation(recommendation.getStructuredExplanation()),
                recommendation.getStatus(), recommendation.getGeneratedAt(), recommendation.getExpiresAt(),
                recommendation.getAcceptedAt(), recommendation.getDismissedAt(), recommendation.getScheduleId());
    }

    private Map<String, Object> readExplanation(String raw) {
        try { return objectMapper.readValue(raw == null ? "{}" : raw, new TypeReference<>() { }); }
        catch (Exception ignored) { return Map.of(); }
    }

    private String writeExplanation(Map<String, Object> explanation) {
        try { return objectMapper.writeValueAsString(explanation == null ? Map.of() : explanation); }
        catch (JsonProcessingException ex) { return "{}"; }
    }

    private Map<String, Object> safeExplanation(Map<String, Object> source) {
        if (source == null || source.isEmpty()) return Map.of();
        Set<String> allowed = Set.of("observed_on_n_days", "usually_around_local_time",
                "time_dispersion_minutes", "occurrence_ratio", "recent_occurrences", "routine_persistence");
        Map<String, Object> safe = new LinkedHashMap<>();
        source.forEach((key, value) -> {
            if (allowed.contains(key) && (value instanceof String || value instanceof Number || value instanceof Boolean)) {
                safe.put(key, value);
            }
        });
        return safe;
    }

    private String valueOrUnknown(String value) { return value == null || value.isBlank() ? "UNKNOWN" : value; }
    private String valueOrNull(String preferred, String fallback) { return preferred == null || preferred.isBlank() ? fallback : preferred; }
    private int boundedLimit(int limit) { return Math.max(1, Math.min(limit <= 0 ? 50 : limit, 100)); }
    private CustomException notFound(String message, String code) { return new CustomException(message, HttpStatus.NOT_FOUND, code); }
    private CustomException conflict(String message, String code) { return new CustomException(message, HttpStatus.CONFLICT, code); }

    public record GenerationResult(RecommendationResponse recommendation, String status, String reason) { }
}
