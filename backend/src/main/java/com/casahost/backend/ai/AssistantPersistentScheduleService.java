package com.casahost.backend.ai;

import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.schedules.dto.ScheduleDetailResponse;
import com.casahost.backend.schedules.dto.UpdateScheduleRequest;
import com.casahost.backend.schedules.service.ScheduleService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalTime;
import java.util.Objects;
import java.util.UUID;

/** Confirmation-bound adapter for updates to an already persisted canonical schedule. */
@Service
public class AssistantPersistentScheduleService {
    private final ScheduleService schedules;
    private final AssistantRuntimeStateService runtime;

    public AssistantPersistentScheduleService(ScheduleService schedules, AssistantRuntimeStateService runtime) {
        this.schedules = schedules;
        this.runtime = runtime;
    }

    @Transactional
    public Proposal proposeTimeUpdate(AssistantToolContextService.ContextRecord context, UUID conversationId,
                                      Long scheduleId, LocalTime localTime) {
        if (context == null || conversationId == null || scheduleId == null || localTime == null)
            throw invalid("SCHEDULE_UPDATE_INPUT_INVALID");
        ScheduleDetailResponse current = schedules.get(context.ownerId(), scheduleId);
        if (!Objects.equals(current.getPropertyId(), context.propertyId())) throw notFound();
        if (localTime.equals(current.getLocalTime())) throw invalid("SCHEDULE_UPDATE_UNCHANGED");
        UUID proposalId = UUID.randomUUID();
        Proposal proposal = new Proposal(proposalId, conversationId, context.propertyId(), scheduleId,
                current.getVersion(), localTime, Instant.now().plusSeconds(120));
        runtime.put("SCHEDULE_UPDATE", proposalId, context.ownerId(), context.propertyId(), context.contextId(),
                conversationId, "PROPOSED", proposal.expiresAt(), "schedule-update:" + proposalId, proposal);
        return proposal;
    }

    @Transactional
    public Result confirm(AssistantToolContextService.ContextRecord context, UUID proposalId) {
        AssistantMutationState state = runtime.requireForUpdate(proposalId, context.ownerId(), context.propertyId(), context.contextId());
        if (!"SCHEDULE_UPDATE".equals(state.getKind())) throw notFound();
        Result replay = runtime.readResult(state, Result.class);
        if (replay != null) return replay;
        Proposal proposal = runtime.readPayload(state, Proposal.class);
        if (state.getExpiresAt().isBefore(Instant.now())) {
            Result expired = new Result(proposalId, "EXPIRED", null, null);
            runtime.update(state, "EXPIRED", expired);
            return expired;
        }
        if (!"PROPOSED".equals(state.getStatus())) return new Result(proposalId, state.getStatus(), null, null);
        ScheduleDetailResponse current = schedules.get(context.ownerId(), proposal.scheduleId());
        if (!Objects.equals(current.getPropertyId(), context.propertyId())) throw notFound();
        if (!Objects.equals(current.getVersion(), proposal.expectedVersion())) throw invalid("SCHEDULE_VERSION_CONFLICT");
        UpdateScheduleRequest request = new UpdateScheduleRequest();
        request.setVersion(current.getVersion());
        request.setPropertyId(context.propertyId());
        request.setSceneId(current.getSceneId());
        request.setName(current.getName());
        request.setDescription(current.getDescription());
        request.setIconKey(current.getIconKey());
        request.setEnabled(current.isEnabled());
        request.setTimezone(current.getTimezone());
        request.setRecurrenceType(current.getRecurrenceType());
        request.setLocalTime(proposal.localTime());
        request.setStartDate(current.getStartDate());
        request.setEndDate(current.getEndDate());
        request.setDaysOfWeek(current.getDaysOfWeek());
        ScheduleDetailResponse updated = schedules.update(context.ownerId(), proposal.scheduleId(), request);
        Result result = new Result(proposalId, "UPDATED", "schedule:" + updated.getId(), updated.getVersion());
        runtime.update(state, "COMPLETED", result);
        return result;
    }

    @Transactional
    public Result cancel(AssistantToolContextService.ContextRecord context, UUID proposalId) {
        AssistantMutationState state = runtime.requireForUpdate(proposalId, context.ownerId(), context.propertyId(), context.contextId());
        if (!"SCHEDULE_UPDATE".equals(state.getKind())) throw notFound();
        Result replay = runtime.readResult(state, Result.class);
        if (replay != null) return replay;
        if (!"PROPOSED".equals(state.getStatus())) return new Result(proposalId, state.getStatus(), null, null);
        Result cancelled = new Result(proposalId, "CANCELLED", null, null);
        runtime.update(state, "CANCELLED", cancelled);
        return cancelled;
    }

    public record Proposal(UUID proposalId, UUID conversationId, Long propertyId, Long scheduleId,
                           Long expectedVersion, LocalTime localTime, Instant expiresAt) { }

    public record Result(UUID proposalId, String status, String scheduleReference, Long version) { }

    private CustomException notFound() { return new CustomException("Schedule not found", HttpStatus.NOT_FOUND, "SCHEDULE_NOT_FOUND"); }
    private CustomException invalid(String code) { return new CustomException("Schedule update cannot be completed", HttpStatus.CONFLICT, code); }
}
