package com.casahost.backend.ai;

import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.schedules.dto.ScheduleDetailResponse;
import com.casahost.backend.schedules.dto.UpdateScheduleRequest;
import com.casahost.backend.schedules.entity.ScheduleRecurrenceType;
import com.casahost.backend.schedules.service.ScheduleService;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class AssistantPersistentScheduleServiceTest {
    private final ScheduleService schedules = mock(ScheduleService.class);
    private final AssistantRuntimeStateService runtime = mock(AssistantRuntimeStateService.class);
    private final AssistantPersistentScheduleService service = new AssistantPersistentScheduleService(schedules, runtime);
    private final AssistantToolContextService.ContextRecord context = new AssistantToolContextService.ContextRecord(
            UUID.randomUUID(), 7L, 5L, Instant.now().plusSeconds(300), null);

    @Test
    void proposalIsInertAndConfirmationUpdatesExactlyOneCanonicalSchedule() {
        UUID conversation = UUID.randomUUID();
        when(schedules.get(7L, 21L)).thenReturn(schedule(5L, 4L, LocalTime.of(19, 0)));
        var proposal = service.proposeTimeUpdate(context, conversation, 21L, LocalTime.of(20, 0));
        verify(schedules, never()).update(any(), any(), any());
        verify(runtime).put(eq("SCHEDULE_UPDATE"), eq(proposal.proposalId()), eq(7L), eq(5L),
                eq(context.contextId()), eq(conversation), eq("PROPOSED"), any(), any(), eq(proposal));

        AssistantMutationState state = mock(AssistantMutationState.class);
        when(runtime.requireForUpdate(proposal.proposalId(), 7L, 5L, context.contextId())).thenReturn(state);
        when(state.getKind()).thenReturn("SCHEDULE_UPDATE");
        when(state.getStatus()).thenReturn("PROPOSED");
        when(state.getExpiresAt()).thenReturn(proposal.expiresAt());
        when(runtime.readPayload(state, AssistantPersistentScheduleService.Proposal.class)).thenReturn(proposal);
        when(schedules.update(eq(7L), eq(21L), any(UpdateScheduleRequest.class)))
                .thenReturn(schedule(5L, 5L, LocalTime.of(20, 0)));

        var result = service.confirm(context, proposal.proposalId());
        assertEquals("UPDATED", result.status());
        verify(schedules, times(1)).update(eq(7L), eq(21L), argThat(request ->
                request.getVersion().equals(4L) && request.getLocalTime().equals(LocalTime.of(20, 0))
                        && request.getPropertyId().equals(5L) && request.getSceneId().equals(13L)));
        verify(runtime).update(state, "COMPLETED", result);
    }

    @Test
    void foreignPropertyAndStaleVersionFailClosedWithoutUpdate() {
        when(schedules.get(7L, 21L)).thenReturn(schedule(6L, 4L, LocalTime.of(19, 0)));
        assertThrows(com.casahost.backend.common.exception.CustomException.class,
                () -> service.proposeTimeUpdate(context, UUID.randomUUID(), 21L, LocalTime.of(20, 0)));
        verify(schedules, never()).update(any(), any(), any());

        UUID proposalId = UUID.randomUUID();
        var proposal = new AssistantPersistentScheduleService.Proposal(proposalId, UUID.randomUUID(), 5L,
                21L, 3L, LocalTime.of(20, 0), Instant.now().plusSeconds(120));
        AssistantMutationState state = mock(AssistantMutationState.class);
        when(runtime.requireForUpdate(proposalId, 7L, 5L, context.contextId())).thenReturn(state);
        when(state.getKind()).thenReturn("SCHEDULE_UPDATE");
        when(state.getStatus()).thenReturn("PROPOSED");
        when(state.getExpiresAt()).thenReturn(proposal.expiresAt());
        when(runtime.readPayload(state, AssistantPersistentScheduleService.Proposal.class)).thenReturn(proposal);
        when(schedules.get(7L, 21L)).thenReturn(schedule(5L, 4L, LocalTime.of(19, 0)));
        assertThrows(com.casahost.backend.common.exception.CustomException.class,
                () -> service.confirm(context, proposalId));
        verify(schedules, never()).update(any(), any(), any());
    }

    @Test
    void cancelledProposalCannotUpdateAndReplayDoesNotDuplicate() {
        UUID proposalId = UUID.randomUUID();
        AssistantMutationState state = mock(AssistantMutationState.class);
        when(runtime.requireForUpdate(proposalId, 7L, 5L, context.contextId())).thenReturn(state);
        when(state.getKind()).thenReturn("SCHEDULE_UPDATE");
        when(state.getStatus()).thenReturn("PROPOSED");
        var cancelled = service.cancel(context, proposalId);
        assertEquals("CANCELLED", cancelled.status());
        verify(runtime).update(state, "CANCELLED", cancelled);
        when(runtime.readResult(state, AssistantPersistentScheduleService.Result.class)).thenReturn(cancelled);
        assertEquals("CANCELLED", service.confirm(context, proposalId).status());
        verify(schedules, never()).update(any(), any(), any());
    }

    private ScheduleDetailResponse schedule(Long propertyId, Long version, LocalTime time) {
        return ScheduleDetailResponse.builder().id(21L).propertyId(propertyId).sceneId(13L)
                .name("Evening light").enabled(true).timezone("Africa/Casablanca")
                .recurrenceType(ScheduleRecurrenceType.DAILY).localTime(time)
                .startDate(LocalDate.now()).daysOfWeek(List.of()).version(version).build();
    }
}
