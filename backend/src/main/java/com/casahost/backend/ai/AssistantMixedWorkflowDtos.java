package com.casahost.backend.ai;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Typed product contract for a bounded plan that combines immediate device
 * actions with a persistent schedule mutation.  The provider may propose this
 * shape, but only Spring validates and executes its constituents.
 */
public final class AssistantMixedWorkflowDtos {
    private AssistantMixedWorkflowDtos() { }

    public static final String DEVICE_ACTION_STEP = "DEVICE_ACTION_STEP";
    public static final String SCHEDULE_MUTATION_STEP = "SCHEDULE_MUTATION_STEP";

    public record StepInput(
            @NotBlank String stepType,
            @NotBlank String roomReference,
            @NotBlank String deviceReference,
            @NotBlank String capability,
            @NotBlank String normalizedAction,
            Object normalizedValue,
            @Valid AssistantCreationDtos.TemporalInput temporal,
            Integer executionOrder) { }

    public record ProposalInput(
            UUID planId,
            UUID conversationId,
            @NotEmpty List<@Valid StepInput> steps,
            Instant expiresAt,
            String planVersion,
            String correlationId) { }

    public record StepView(String stepId, int order, String stepType, String roomName,
                           String deviceName, String action, Object value,
                           String localTime, String timezone, String status, String detail) { }

    public record PlanView(UUID planId, UUID conversationId, String propertyId,
                           String status, String planVersion, boolean confirmationRequired,
                           Instant expiresAt, List<StepView> steps) { }

    public record ResultView(UUID planId, String status, List<StepView> steps,
                             int completedCount, int failedCount, int skippedCount,
                             Instant startedAt, Instant completedAt, String correlationId) { }
}
