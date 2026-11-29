package com.casahost.backend.ai;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;

/** Versioned, bounded contracts for R15.6 proposal/confirmation boundaries. */
public final class AssistantCreationDtos {
    private AssistantCreationDtos() { }

    @JsonIgnoreProperties(ignoreUnknown = false)
    public record TemporalInput(@NotBlank String recurrenceType, @NotNull LocalTime localTime,
                                @NotBlank String timezone, @NotNull LocalDate startDate,
                                LocalDate endDate, List<String> daysOfWeek, String sourceExpression) { }

    @JsonIgnoreProperties(ignoreUnknown = false)
    public record ScheduleProposalInput(
            UUID proposalId, UUID conversationId, @NotBlank String displayName,
            Long sceneId, String sceneReference, Long deviceId, @NotBlank String roomReference,
            @NotBlank String deviceReference, @NotBlank String capability,
            String normalizedAction, Object normalizedValue,
            @NotNull @Valid TemporalInput temporal, Boolean enabledOnCreate,
            Instant expiresAt, Integer proposalVersion, String correlationId,
            String propertyContextReference, String confirmationState, String status) { }

    @JsonIgnoreProperties(ignoreUnknown = false)
    public record SceneActionInput(@NotNull Integer executionOrder, @NotBlank String roomReference,
                                   @NotBlank String deviceReference, @NotBlank String capability,
                                   String normalizedAction, Object normalizedValue) { }

    @JsonIgnoreProperties(ignoreUnknown = false)
    public record SceneProposalInput(
            UUID proposalId, UUID conversationId, @NotBlank String displayName,
            @NotNull @Valid List<@Valid SceneActionInput> actions,
            Instant expiresAt, Integer proposalVersion, String correlationId,
            String propertyContextReference, String confirmationState, String status) { }

    public record ScheduleProposalRequest(UUID contextId, @Valid ScheduleProposalInput input) { }
    public record SceneProposalRequest(UUID contextId, @Valid SceneProposalInput input) { }
    public record ConfirmationRequest(UUID contextId, UUID proposalId, Boolean confirmed) { }
    public record ProposalEnvelope(String apiVersion, String outcome, Object proposal,
                                   List<String> candidates, String message) { }
    public record ScheduleCreationResult(UUID proposalId, String resourceReference, String displayName,
                                         String status, String summary, String localTime, String timezone,
                                         String recurrence, Instant createdAt, String correlationId) { }
    public record SceneCreationResult(UUID proposalId, String resourceReference, String displayName,
                                      String status, String summary, int actionCount,
                                      Instant createdAt, String correlationId) { }
}
