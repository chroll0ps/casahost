package com.casahost.backend.ai;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Size;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Versioned, owner-safe contracts for the internal assistant read boundary.
 * These DTOs deliberately contain no JPA entities, operational identifiers or
 * mutation fields.  The opaque context is the only scope carried by callers.
 */
public final class AssistantToolDtos {
    private AssistantToolDtos() { }

    public record ContextResponse(UUID contextId, Instant expiresAt, String scope, String apiVersion) { }

    @JsonIgnoreProperties(ignoreUnknown = false)
    public record EmptyInput() { }

    @JsonIgnoreProperties(ignoreUnknown = false)
    public record ListDevicesInput(
            @Size(max = 160) String roomReference,
            @Size(max = 80) String deviceType,
            @Size(max = 80) String capability,
            @Max(100) Integer limit) { }

    @JsonIgnoreProperties(ignoreUnknown = false)
    public record DeviceStateInput(
            @Size(max = 160) String roomReference,
            @Size(max = 160) String deviceReference) { }

    @JsonIgnoreProperties(ignoreUnknown = false)
    public record RecommendationExplanationInput(
            @jakarta.validation.constraints.NotBlank @Size(max = 160) String recommendationReference) { }

    @JsonIgnoreProperties(ignoreUnknown = false)
    public record ToolEnvelope(
            String apiVersion,
            String tool,
            String outcome,
            Object data,
            List<String> candidates,
            String message) { }

    public record PropertySummary(String displayName, String timezone, int roomCount, int deviceCount) { }

    public record RoomView(String reference, String displayName, String type) { }

    public record DeviceView(
            String reference,
            String displayName,
            String room,
            String deviceType,
            List<String> capabilities,
            String availability) { }

    public record DeviceStateView(
            String device,
            String stateStatus,
            Map<String, Object> knownState,
            Long revision,
            Instant lastConfirmedAt) { }

    public record ScheduleView(
            String reference,
            String name,
            String scene,
            String actionSummary,
            String localTime,
            String timezone,
            String recurrence,
            List<String> daysOfWeek,
            boolean enabled) { }

    public record UpcomingScheduleView(String status, String reference, String name, String timezone,
            String recurrence, String localTime, Instant nextRunAt) { }

    public record SceneView(String reference, String name, String description, boolean active,
            int actionCount, int enabledActionCount) { }

    public record SceneActionView(int order, String device, String room, String operation,
            Object parameters, boolean enabled) { }

    public record SceneDetailView(String reference, String name, String description,
            boolean active, List<SceneActionView> actions) { }

    public record AutomationView(String reference, String name, boolean enabled,
            String triggerType, String sourceDevice, String scene) { }

    public record AutomationDetailView(String reference, String name, String description,
            boolean enabled, String triggerType, String sourceField,
            String comparisonOperator, Object comparisonValue, Object conditionTree,
            String sourceDevice, String scene, int cooldownSeconds) { }

    public record RecommendationView(
            String recommendationReference,
            String type,
            String status,
            String device,
            String room,
            String suggestedAction,
            String suggestedLocalTime,
            Map<String, Object> explanation) { }

    /** Owner-safe, versioned evidence projection; no model internals. */
    public record RecommendationExplanationEvidence(
            String recommendationReference,
            String recommendationType,
            String evidenceKind,
            String observedBehaviorSummary,
            String localTimeWindow,
            Integer distinctDayCount,
            Integer occurrenceCount,
            String existingScheduleStatus,
            String decisionOutcome,
            String dataReadiness,
            String timingSource,
            List<String> explanationFactors,
            List<String> limitations,
            String evidenceSource,
            Instant generatedAt) { }

    /** Structured device-action proposal input; text/IDs are never authorization. */
    @JsonIgnoreProperties(ignoreUnknown = false)
    public record DeviceActionProposalInput(
            UUID proposalId,
            UUID conversationId,
            @jakarta.validation.constraints.NotBlank @Size(max = 160) String roomReference,
            @jakarta.validation.constraints.NotBlank @Size(max = 160) String deviceReference,
            @jakarta.validation.constraints.NotBlank @Size(max = 64) String capability,
            @jakarta.validation.constraints.NotBlank @Size(max = 64) String normalizedAction,
            Object normalizedValue,
            Instant expiresAt,
            @Size(max = 128) String correlationId) { }

    @JsonIgnoreProperties(ignoreUnknown = false)
    public record DeviceActionProposalRequest(UUID contextId, DeviceActionProposalInput input) { }

    @JsonIgnoreProperties(ignoreUnknown = false)
    public record DeviceActionConfirmationRequest(UUID contextId, UUID proposalId, Boolean confirmed) {
        public DeviceActionConfirmationRequest(UUID contextId, UUID proposalId) {
            this(contextId, proposalId, Boolean.FALSE);
        }
    }

    public record DeviceActionProposalView(
            UUID proposalId,
            UUID conversationId,
            String roomReference,
            String deviceReference,
            String capability,
            String normalizedAction,
            Object normalizedValue,
            String confirmationState,
            Instant expiresAt,
            String policyVersion) { }

    public record DeviceActionProposalEnvelope(
            String apiVersion,
            String outcome,
            DeviceActionProposalView proposal,
            List<String> candidates,
            String message) { }

    public record DeviceActionResult(
            UUID proposalId,
            String executionId,
            String resultStatus,
            String deviceReference,
            String action,
            Object value,
            String commandStatus,
            String physicalOutcome,
            Instant executedAt,
            String correlationId) { }
}
