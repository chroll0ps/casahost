package com.casahost.backend.ai;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Owner-safe, versioned workflow projections. */
public final class AssistantWorkflowDtos {
    private AssistantWorkflowDtos() { }

    public record StepInput(
            @NotBlank String roomReference,
            @NotBlank String deviceReference,
            @NotBlank String capability,
            @NotBlank String normalizedAction,
            Object normalizedValue,
            Integer executionOrder) { }

    public record ProposalInput(
            UUID workflowId,
            UUID conversationId,
            @NotEmpty List<@Valid StepInput> steps,
            Instant expiresAt,
            String planVersion,
            String correlationId,
            boolean simulateFailure) { }

    public record StepView(String stepId, int order, String roomName, String deviceName,
                           String action, Object value, String status, String detail) { }

    public record PlanView(UUID workflowId, UUID conversationId, String propertyId,
                           String status, String planVersion, boolean confirmationRequired,
                           Instant expiresAt, List<StepView> steps) { }

    public record ResultView(UUID workflowId, String status, List<StepView> steps,
                             int completedCount, int failedCount, int skippedCount,
                             Instant startedAt, Instant completedAt, String correlationId) { }
}
