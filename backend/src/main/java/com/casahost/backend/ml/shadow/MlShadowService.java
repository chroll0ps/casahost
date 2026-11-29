package com.casahost.backend.ml.shadow;

import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import com.casahost.backend.ml.gateway.MlContracts;
import com.casahost.backend.ml.gateway.MlGateway;
import com.casahost.backend.ml.gateway.MlGatewayException;
import com.casahost.backend.ml.gateway.MlPseudonymizer;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.scenes.repository.SceneExecutionActionRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.scheduling.annotation.Scheduled;

import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Spring-authoritative shadow evaluation. This service records predictions and
 * later evidence only; it has no execution path to schedules, MQTT, or
 * devices.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MlShadowService {
    public static final String ACTION_RANKER_COMPONENT = "ACTION_RANKER";
    public static final String NEXT_ACTION_MODEL_FAMILY = "NEXT_ACTION";
    public static final String SUPPORTED_ACTION_DOMAIN = "R5_SUPPORTED_ACTION_TAXONOMY_V1";
    public static final String DETERMINISTIC_TIMING_SOURCE = "DETERMINISTIC_TIME_BASELINE";

    private static final Set<MlShadowAssignmentStatus> ACTIVE_ASSIGNMENT_STATES =
            Set.of(MlShadowAssignmentStatus.SHADOW);
    private static final Set<String> SUPPORTED_ACTIONS = Set.of(
            "TURN_ON", "TURN_OFF", "SET_BRIGHTNESS", "SET_TEMPERATURE", "SET_MODE",
            "SET_FAN_SPEED", "LOCK", "UNLOCK", "OPEN", "CLOSE", "SET_POSITION");

    private final MlShadowAssignmentRepository assignmentRepository;
    private final MlShadowPredictionRepository predictionRepository;
    private final DeviceCommandRepository deviceCommandRepository;
    private final ControllableDeviceRepository deviceRepository;
    private final PropertyRepository propertyRepository;
    private final SceneExecutionActionRepository sceneExecutionActionRepository;
    private final MlGateway mlGateway;
    private final MlPseudonymizer pseudonymizer;
    private final MlShadowProperties properties;
    private final MlShadowMetrics metrics;
    private final ObjectMapper objectMapper;

    /** Explicit, operator-controlled assignment creation. It never creates ACTIVE state. */
    @Transactional
    public MlShadowAssignment createAssignment(Long propertyId, String modelFamily, String modelComponent,
                                               String modelVersion, String featureVersion, String taxonomyVersion,
                                               String decisionPolicyVersion) {
        if (!properties.isEnabled()) throw new IllegalStateException("ML shadow evaluation is disabled");
        if (propertyId == null || propertyRepository.findById(propertyId).isEmpty()) {
            throw new EntityNotFoundException("Property not found");
        }
        validateEligibleComponent(modelFamily, modelComponent);
        MlShadowAssignment assignment = MlShadowAssignment.builder()
                .propertyId(propertyId)
                .modelFamily(modelFamily)
                .modelComponent(modelComponent)
                .modelVersion(nonBlankOrUnknown(modelVersion))
                .featureVersion(featureVersion)
                .taxonomyVersion(taxonomyVersion)
                .decisionPolicyVersion(decisionPolicyVersion)
                .status(MlShadowAssignmentStatus.PENDING)
                .startedAt(Instant.now())
                .build();
        return assignmentRepository.saveAndFlush(assignment);
    }

    @Transactional
    public MlShadowAssignment startAssignment(Long assignmentId) {
        MlShadowAssignment assignment = assignmentRepository.findForUpdate(assignmentId)
                .orElseThrow(() -> new EntityNotFoundException("Shadow assignment not found"));
        validateEligibleComponent(assignment.getModelFamily(), assignment.getModelComponent());
        if (assignment.getStatus() == MlShadowAssignmentStatus.PENDING
                || assignment.getStatus() == MlShadowAssignmentStatus.PAUSED) {
            assignment.setStatus(MlShadowAssignmentStatus.SHADOW);
            if (assignment.getStartedAt() == null) assignment.setStartedAt(Instant.now());
        }
        return assignmentRepository.saveAndFlush(assignment);
    }

    @Transactional
    public MlShadowAssignment pauseAssignment(Long assignmentId) {
        MlShadowAssignment assignment = assignmentRepository.findForUpdate(assignmentId)
                .orElseThrow(() -> new EntityNotFoundException("Shadow assignment not found"));
        if (assignment.getStatus() == MlShadowAssignmentStatus.SHADOW) assignment.setStatus(MlShadowAssignmentStatus.PAUSED);
        assignment.setEndedAt(Instant.now());
        return assignmentRepository.saveAndFlush(assignment);
    }

    /**
     * Called asynchronously after a successful, durable command. Repeated
     * calls with the same request id are safe and do not create another row.
     */
    @Transactional
    public Optional<MlShadowPrediction> observeSuccessfulManualCommand(String requestId, String correlationId) {
        if (!properties.isEnabled() || requestId == null || requestId.isBlank()) return Optional.empty();
        DeviceCommand command = deviceCommandRepository.findByRequestId(requestId).orElse(null);
        if (!isEligibleManualCommand(command)) return Optional.empty();

        ControllableDevice device = deviceRepository.findById(command.getControllableDeviceId()).orElse(null);
        if (device == null) return Optional.empty();
        Long propertyId = device.getPropertyId();
        Optional<MlShadowAssignment> assignment = assignmentRepository
                .findByPropertyIdAndModelComponentAndStatusIn(propertyId, ACTION_RANKER_COMPONENT, ACTIVE_ASSIGNMENT_STATES)
                .stream().findFirst();
        if (assignment.isEmpty()) return Optional.empty();

        reconcilePrevious(assignment.get(), command, correlationId);
        String predictionRequestId = "shadow-" + requestId;
        Optional<MlShadowPrediction> existing = predictionRepository.findByPredictionRequestId(predictionRequestId);
        if (existing.isPresent()) return existing;

        MlShadowPrediction prediction = predict(assignment.get(), command, device, predictionRequestId, correlationId);
        return Optional.of(predictionRepository.saveAndFlush(prediction));
    }

    @Transactional
    @Scheduled(fixedDelayString = "${casahost.ml.shadow.expiry-scan-ms:600000}")
    public int expireUnresolved() {
        if (!properties.isEnabled()) return 0;
        Instant cutoff = Instant.now().minus(properties.getReconciliationWindow());
        int expired = 0;
        for (MlShadowAssignment assignment : assignmentRepository.findAll()) {
            if (assignment.getStatus() != MlShadowAssignmentStatus.SHADOW) continue;
            List<MlShadowPrediction> open = predictionRepository.findByAssignmentIdAndReconciliationStatusIn(
                    assignment.getId(), Set.of(MlShadowReconciliationStatus.UNRESOLVED));
            for (MlShadowPrediction prediction : open) {
                if (prediction.getObservationCutoffUtc().isBefore(cutoff)) {
                    prediction.setReconciliationStatus(MlShadowReconciliationStatus.EXPIRED_UNRESOLVED);
                    prediction.setReconciledAt(Instant.now());
                    predictionRepository.save(prediction);
                    metrics.markUnresolved();
                    expired++;
                }
            }
        }
        return expired;
    }

    @Transactional(readOnly = true)
    public MlShadowReport report(Long propertyId, Long assignmentId) {
        MlShadowAssignment assignment = assignmentRepository.findById(assignmentId)
                .filter(item -> Objects.equals(item.getPropertyId(), propertyId))
                .orElseThrow(() -> new EntityNotFoundException("Shadow assignment not found"));
        List<MlShadowPrediction> rows = predictionRepository.findByPropertyIdAndAssignmentIdOrderByGeneratedAtDesc(
                propertyId, assignmentId, PageRequest.of(0, 10_000));
        long observations = rows.size();
        long predictions = rows.stream().filter(item -> item.getPredictionDecision() == MlShadowPredictionDecision.PREDICT).count();
        long abstentions = observations - predictions;
        long matched = rows.stream().filter(item -> item.getReconciliationStatus() == MlShadowReconciliationStatus.MATCHED).count();
        long mismatched = rows.stream().filter(item -> item.getReconciliationStatus() == MlShadowReconciliationStatus.MISMATCHED).count();
        long unsupported = rows.stream().filter(item -> item.getReconciliationStatus() == MlShadowReconciliationStatus.UNSUPPORTED_ACTUAL).count();
        long resolved = matched + mismatched + unsupported;
        long falseConfident = rows.stream()
                .filter(item -> item.getReconciliationStatus() == MlShadowReconciliationStatus.MISMATCHED)
                .filter(item -> item.getTop1Score() != null && item.getTop1Score() >= item.getConfidenceThreshold())
                .count();
        List<Double> errors = rows.stream().map(MlShadowPrediction::getTimingAbsoluteErrorMinutes)
                .filter(Objects::nonNull).sorted().toList();
        double coverage = observations == 0 ? 0d : (double) predictions / observations;
        double abstentionRate = observations == 0 ? 0d : (double) abstentions / observations;
        Double precision = matched + mismatched == 0 ? null : (double) matched / (matched + mismatched);
        Double falseRate = mismatched == 0 ? 0d : (double) falseConfident / mismatched;
        String status = qualificationStatus(assignment, resolved, predictions, matched, mismatched, unsupported, falseRate, precision);
        Map<String, Long> currentDistribution = new HashMap<>();
        rows.stream().map(MlShadowPrediction::getPredictedCapability).filter(Objects::nonNull)
                .forEach(key -> currentDistribution.merge(key, 1L, Long::sum));
        MlShadowDriftStatus driftStatus = MlShadowDriftDiagnostics.compare(currentDistribution, Map.of(),
                properties.getMinimumResolvedObservations());
        Map<String, MlShadowConfidenceBand> confidenceBands = confidenceBands(rows);
        MlShadowReport report = new MlShadowReport(propertyId, assignmentId, assignment.getModelVersion(),
                properties.getQualificationPolicyVersion(), status, observations, resolved,
                Math.max(0, observations - resolved), predictions, abstentions, matched + mismatched,
                unsupported, matched, coverage, abstentionRate, precision, falseConfident, falseRate,
                errors.isEmpty() ? null : errors.stream().mapToDouble(Double::doubleValue).average().orElse(0d),
                percentile(errors, 0.50), percentile(errors, 0.90), driftStatus, confidenceBands);
        metrics.recordReport(report, properties.getMinimumResolvedObservations());
        return report;
    }

    /** Explicit qualification review; it never promotes an assignment to ACTIVE. */
    @Transactional
    public MlShadowReport evaluateAndPersistQualification(Long propertyId, Long assignmentId) {
        MlShadowReport report = report(propertyId, assignmentId);
        MlShadowAssignment assignment = assignmentRepository.findForUpdate(assignmentId)
                .filter(item -> Objects.equals(item.getPropertyId(), propertyId))
                .orElseThrow(() -> new EntityNotFoundException("Shadow assignment not found"));
        if ("QUALIFIED".equals(report.qualificationStatus())) {
            assignment.setStatus(MlShadowAssignmentStatus.QUALIFIED);
        } else if ("FAILED_QUALIFICATION".equals(report.qualificationStatus())) {
            assignment.setStatus(MlShadowAssignmentStatus.FAILED_QUALIFICATION);
        }
        assignmentRepository.saveAndFlush(assignment);
        return report;
    }

    private MlShadowPrediction predict(MlShadowAssignment assignment, DeviceCommand command,
                                        ControllableDevice device, String requestId, String correlationId) {
        Instant cutoff = command.getRequestedAt() == null ? Instant.now() : command.getRequestedAt();
        String normalizedAction = command.getCapabilityCode() == null ? "UNKNOWN" : command.getCapabilityCode().toUpperCase(Locale.ROOT);
        String normalizedValue = safeNormalizedValue(command.getParameters(), normalizedAction);
        MlShadowPrediction.MlShadowPredictionBuilder builder = MlShadowPrediction.builder()
                .assignmentId(assignment.getId())
                .propertyId(device.getPropertyId())
                .predictionRequestId(requestId)
                .correlationId(safeCorrelation(correlationId))
                .observationCutoffUtc(cutoff)
                .modelFamily(assignment.getModelFamily())
                .modelComponent(assignment.getModelComponent())
                .modelVersion(assignment.getModelVersion())
                .featureVersion(assignment.getFeatureVersion())
                .taxonomyVersion(assignment.getTaxonomyVersion())
                .decisionPolicyVersion(assignment.getDecisionPolicyVersion())
                .confidenceThreshold(properties.getConfidenceThreshold())
                .supportedActionDomain(SUPPORTED_ACTION_DOMAIN)
                .generatedAt(Instant.now())
                .reconciliationStatus(MlShadowReconciliationStatus.UNRESOLVED);
        try {
            MlContracts.NextActionPredictionResponse response = mlGateway.predictNextAction(
                    pseudonymizer.property(device.getPropertyId()),
                    new MlContracts.NextActionRequest(featureContext(device, normalizedAction, normalizedValue, cutoff),
                            normalizedValue != null, false), correlationId);
            if (response == null || !"PREDICT".equalsIgnoreCase(response.predictionDecision())
                    || response.predictedAction() == null) {
                metrics.abstention();
                return builder.predictionDecision(MlShadowPredictionDecision.ABSTAIN)
                        .abstentionReason(response == null ? "EMPTY_RESPONSE" : safeReason(response.abstentionReason()))
                        .reconciliationStatus(MlShadowReconciliationStatus.ABSTAINED)
                        .modelVersion(response == null || response.modelVersion() == null ? assignment.getModelVersion() : response.modelVersion())
                        .featureVersion(response == null ? assignment.getFeatureVersion() : response.featureVersion())
                        .build();
            }
            MlContracts.PredictedAction action = response.predictedAction();
            metrics.prediction();
            return builder.predictionDecision(MlShadowPredictionDecision.PREDICT)
                    .predictedDeviceIdPseudo(action.deviceIdPseudo())
                    .predictedDeviceType(action.deviceType())
                    .predictedCapability(action.capability())
                    .predictedAction(action.normalizedAction())
                    .predictedValue(action.normalizedValue())
                    .top1Score(response.modelScore())
                    .expectedMinutesUntilAction(response.expectedMinutesUntilAction())
                    .timingSource(response.timingSource())
                    .abstentionReason(response.abstentionReason())
                    .modelVersion(response.modelVersion() == null ? assignment.getModelVersion() : response.modelVersion())
                    .featureVersion(response.featureVersion() == null ? assignment.getFeatureVersion() : response.featureVersion())
                    .build();
        } catch (MlGatewayException ex) {
            metrics.inferenceError();
            log.info("ML shadow inference unavailable property={} kind={} correlationId={}",
                    device.getPropertyId(), ex.getKind(), safeCorrelation(correlationId));
            return builder.predictionDecision(MlShadowPredictionDecision.ABSTAIN)
                    .abstentionReason("ML_SERVICE_UNAVAILABLE")
                    .reconciliationStatus(MlShadowReconciliationStatus.INFERENCE_ERROR)
                    .build();
        } catch (RuntimeException ex) {
            metrics.inferenceError();
            log.info("ML shadow inference failed property={} correlationId={}", device.getPropertyId(), safeCorrelation(correlationId));
            return builder.predictionDecision(MlShadowPredictionDecision.ABSTAIN)
                    .abstentionReason("INVALID_SHADOW_RESPONSE")
                    .reconciliationStatus(MlShadowReconciliationStatus.INFERENCE_ERROR)
                    .build();
        }
    }

    private void reconcilePrevious(MlShadowAssignment assignment, DeviceCommand actual, String correlationId) {
        List<MlShadowPrediction> candidates = predictionRepository.findPreviousUnresolvedForUpdate(
                actualDeviceProperty(actual), assignment.getId(), actual.getRequestedAt(),
                MlShadowPredictionDecision.PREDICT, MlShadowReconciliationStatus.UNRESOLVED,
                PageRequest.of(0, 1));
        if (candidates.isEmpty()) return;
        MlShadowPrediction prediction = candidates.get(0);
        Instant actualAt = actual.getRequestedAt() == null ? Instant.now() : actual.getRequestedAt();
        if (actualAt.isAfter(prediction.getObservationCutoffUtc().plus(properties.getReconciliationWindow()))) {
            prediction.setReconciliationStatus(MlShadowReconciliationStatus.EXPIRED_UNRESOLVED);
            prediction.setReconciledAt(Instant.now());
            predictionRepository.save(prediction);
            metrics.markUnresolved();
            return;
        }
        ControllableDevice device = deviceRepository.findByIdAndPropertyId(actual.getControllableDeviceId(), actualDeviceProperty(actual)).orElse(null);
        if (device == null) return;
        String actualCapability = upper(actual.getCapabilityCode());
        String actualAction = actualCapability;
        String actualValue = safeNormalizedValue(actual.getParameters(), actualAction);
        prediction.setActualDeviceIdPseudo(pseudonymizer.device(device.getId()));
        prediction.setActualDeviceType(device.getDeviceType() == null ? null : device.getDeviceType().name());
        prediction.setActualCapability(actualCapability);
        prediction.setActualAction(actualAction);
        prediction.setActualValue(actualValue);
        prediction.setActualObservedAt(actualAt);
        prediction.setReconciledAt(Instant.now());
        if (!SUPPORTED_ACTIONS.contains(actualCapability)) {
            prediction.setReconciliationStatus(MlShadowReconciliationStatus.UNSUPPORTED_ACTUAL);
        } else {
            boolean match = Objects.equals(prediction.getPredictedDeviceIdPseudo(), pseudonymizer.device(device.getId()))
                    && equalsIgnoreCase(prediction.getPredictedDeviceType(), device.getDeviceType() == null ? null : device.getDeviceType().name())
                    && equalsIgnoreCase(prediction.getPredictedCapability(), actualCapability)
                    && equalsIgnoreCase(prediction.getPredictedAction(), actualAction);
            prediction.setReconciliationStatus(match ? MlShadowReconciliationStatus.MATCHED : MlShadowReconciliationStatus.MISMATCHED);
            if (match) metrics.match(); else metrics.mismatch(isConfident(prediction));
            setTimingError(prediction, actualAt);
        }
        metrics.reconciliation();
        predictionRepository.save(prediction);
    }

    private void setTimingError(MlShadowPrediction prediction, Instant actualAt) {
        if (!DETERMINISTIC_TIMING_SOURCE.equalsIgnoreCase(prediction.getTimingSource())
                || prediction.getExpectedMinutesUntilAction() == null) return;
        double actualMinutes = Duration.between(prediction.getObservationCutoffUtc(), actualAt).toMillis() / 60000d;
        prediction.setTimingAbsoluteErrorMinutes(Math.abs(actualMinutes - prediction.getExpectedMinutesUntilAction()));
    }

    private boolean isEligibleManualCommand(DeviceCommand command) {
        if (command == null || command.getStatus() != CommandStatus.SUCCESS || command.getSceneExecution() != null) return false;
        if (command.getId() != null && sceneExecutionActionRepository.existsByDeviceCommandId(command.getId())) return false;
        return command.getDataEnvironment() != com.casahost.backend.ml.data.DataEnvironment.TEST
                && command.getPhysicalSource() != com.casahost.backend.ml.data.PhysicalSource.SIMULATOR;
    }

    private Long resolvePropertyId(DeviceCommand command) {
        ControllableDevice device = deviceRepository.findById(command.getControllableDeviceId()).orElse(null);
        return device == null ? -1L : device.getPropertyId();
    }

    private Long actualDeviceProperty(DeviceCommand command) { return resolvePropertyId(command); }

    private Map<String, Object> featureContext(ControllableDevice device, String action, String value, Instant cutoff) {
        Map<String, Object> context = new LinkedHashMap<>();
        context.put("device_id_pseudo", pseudonymizer.device(device.getId()));
        context.put("device_type", device.getDeviceType() == null ? "UNKNOWN" : device.getDeviceType().name());
        context.put("capability", action);
        context.put("normalized_action", action);
        if (value != null) context.put("normalized_value", value);
        context.put("observation_cutoff_utc", cutoff.toString());
        context.put("data_environment", "SHADOW_RUNTIME");
        return context;
    }

    private String safeNormalizedValue(String rawParameters, String action) {
        if (rawParameters == null || rawParameters.isBlank()) return null;
        try {
            JsonNode node = objectMapper.readTree(rawParameters);
            if (node == null || !node.isObject()) return null;
            String field = switch (action) {
                case "SET_BRIGHTNESS" -> "brightness";
                case "SET_TEMPERATURE" -> "temperature";
                case "SET_MODE" -> "mode";
                case "SET_FAN_SPEED" -> "fanSpeed";
                case "SET_POSITION" -> "position";
                default -> "value";
            };
            JsonNode value = node.get(field);
            if (value == null || value.isContainerNode()) return null;
            String text = value.asText();
            return text != null && text.length() <= 64 ? text : null;
        } catch (Exception ignored) {
            return null;
        }
    }

    private String qualificationStatus(MlShadowAssignment assignment, long resolved, long predictions,
                                       long matched, long mismatched, long unsupported,
                                       double falseRate, Double precision) {
        if (resolved < properties.getMinimumResolvedObservations()
                || predictions < properties.getMinimumPredictionCount()
                || matched + mismatched < properties.getMinimumSupportedOutcomes()) return "COLLECTING";
        if (precision != null && precision >= properties.getMinimumSelectivePrecision()
                && falseRate <= properties.getMaximumFalseConfidentRate()) return "QUALIFIED";
        return "FAILED_QUALIFICATION";
    }

    private Double percentile(List<Double> values, double quantile) {
        if (values.isEmpty()) return null;
        int index = Math.min(values.size() - 1, Math.max(0, (int) Math.ceil(quantile * values.size()) - 1));
        return values.get(index);
    }

    private Map<String, MlShadowConfidenceBand> confidenceBands(List<MlShadowPrediction> rows) {
        Map<String, long[]> counts = new LinkedHashMap<>();
        for (MlShadowPrediction row : rows) {
            if (row.getPredictionDecision() != MlShadowPredictionDecision.PREDICT || row.getTop1Score() == null) continue;
            String band = confidenceBand(row.getTop1Score());
            long[] values = counts.computeIfAbsent(band, ignored -> new long[3]);
            values[0]++;
            if (row.getReconciliationStatus() == MlShadowReconciliationStatus.MATCHED
                    || row.getReconciliationStatus() == MlShadowReconciliationStatus.MISMATCHED) {
                values[1]++;
                if (row.getReconciliationStatus() == MlShadowReconciliationStatus.MATCHED) values[2]++;
            }
        }
        Map<String, MlShadowConfidenceBand> result = new LinkedHashMap<>();
        counts.forEach((band, values) -> result.put(band,
                new MlShadowConfidenceBand(values[0], values[1], values[2],
                        values[1] == 0 ? null : (double) values[2] / values[1])));
        return result;
    }

    private String confidenceBand(double score) {
        if (score < 0.50d) return "0.00-0.50";
        if (score < 0.70d) return "0.50-0.70";
        if (score < 0.85d) return "0.70-0.85";
        if (score < 0.95d) return "0.85-0.95";
        return "0.95-1.00";
    }

    private boolean isConfident(MlShadowPrediction prediction) {
        return prediction.getTop1Score() != null && prediction.getTop1Score() >= prediction.getConfidenceThreshold();
    }

    private void validateEligibleComponent(String family, String component) {
        if (!NEXT_ACTION_MODEL_FAMILY.equalsIgnoreCase(family)
                || !ACTION_RANKER_COMPONENT.equalsIgnoreCase(component)) {
            throw new IllegalArgumentException("Only the offline-validated NEXT_ACTION/ACTION_RANKER component may enter shadow");
        }
    }

    private String safeReason(String reason) { return reason == null || reason.isBlank() ? "ABSTAINED" : reason.substring(0, Math.min(reason.length(), 120)); }
    private String safeCorrelation(String correlationId) { return correlationId == null ? null : correlationId.substring(0, Math.min(128, correlationId.length())); }
    private String upper(String value) { return value == null ? null : value.toUpperCase(Locale.ROOT); }
    private boolean equalsIgnoreCase(String left, String right) { return left == null ? right == null : left.equalsIgnoreCase(right); }
    private String nonBlankOrUnknown(String value) { return value == null || value.isBlank() ? "UNKNOWN" : value; }
}
