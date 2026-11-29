package com.casahost.backend.ai;

import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.scenes.dto.SceneActionResponse;
import com.casahost.backend.scenes.dto.SceneDetailResponse;
import com.casahost.backend.scenes.dto.SceneExecutionResponse;
import com.casahost.backend.scenes.service.SceneExecutionService;
import com.casahost.backend.scenes.service.SceneService;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AssistantExistingSceneServiceTest {
    private final SceneService scenes = mock(SceneService.class);
    private final SceneExecutionService executions = mock(SceneExecutionService.class);
    private final AssistantRuntimeStateService runtime = mock(AssistantRuntimeStateService.class);
    private final AssistantExistingSceneService service = new AssistantExistingSceneService(scenes, executions, runtime);
    private final AssistantToolContextService.ContextRecord context = new AssistantToolContextService.ContextRecord(
            UUID.randomUUID(), 7L, 5L, Instant.now().plusSeconds(300), null);

    @Test
    void lowRiskExistingSceneUsesCanonicalExecutorOnce() {
        when(scenes.get(7L, 13L)).thenReturn(scene(5L, 4L, CapabilityCode.TURN_OFF));
        when(executions.execute(eq(7L), eq(13L), anyString())).thenReturn(SceneExecutionResponse.builder()
                .executionId(91L).sceneId(13L).status("PENDING").build());
        var prepared = service.prepare(context, UUID.randomUUID(), 13L);
        assertEquals("SUBMITTED", prepared.status());
        assertEquals("NO_CONFIRMATION_REQUIRED", prepared.risk());
        assertEquals(91L, prepared.executionId());
        verify(executions, times(1)).execute(eq(7L), eq(13L), startsWith("assistant-scene:"));
        verifyNoInteractions(runtime);
    }

    @Test
    void blockedOrForeignSceneNeverReachesExecution() {
        when(scenes.get(7L, 13L)).thenReturn(scene(5L, 4L, CapabilityCode.UNLOCK));
        assertEquals("BLOCKED", service.prepare(context, UUID.randomUUID(), 13L).status());
        when(scenes.get(7L, 13L)).thenReturn(scene(6L, 4L, CapabilityCode.TURN_OFF));
        assertThrows(com.casahost.backend.common.exception.CustomException.class,
                () -> service.prepare(context, UUID.randomUUID(), 13L));
        verifyNoInteractions(executions);
    }

    @Test
    void confirmationRechecksCanonicalVersionAndCancellationRemainsInert() {
        UUID conversation = UUID.randomUUID();
        when(scenes.get(7L, 13L)).thenReturn(scene(5L, 4L, CapabilityCode.LOCK));
        var prepared = service.prepare(context, conversation, 13L);
        assertEquals("PROPOSED", prepared.status());
        verifyNoInteractions(executions);
        AssistantMutationState state = mock(AssistantMutationState.class);
        when(runtime.requireForUpdate(prepared.proposalId(), 7L, 5L, context.contextId())).thenReturn(state);
        when(state.getKind()).thenReturn("SCENE_RUN");
        when(state.getStatus()).thenReturn("PROPOSED");
        when(state.getExpiresAt()).thenReturn(prepared.expiresAt());
        var proposal = new AssistantExistingSceneService.Proposal(prepared.proposalId(), conversation, 5L,
                13L, 4L, prepared.expiresAt());
        when(runtime.readPayload(state, AssistantExistingSceneService.Proposal.class)).thenReturn(proposal);
        when(scenes.get(7L, 13L)).thenReturn(scene(5L, 5L, CapabilityCode.LOCK));
        assertThrows(com.casahost.backend.common.exception.CustomException.class,
                () -> service.confirm(context, prepared.proposalId()));
        verifyNoInteractions(executions);
        var cancelled = service.cancel(context, prepared.proposalId());
        assertEquals("CANCELLED", cancelled.status());
        when(runtime.readResult(state, AssistantExistingSceneService.Result.class)).thenReturn(cancelled);
        assertEquals("CANCELLED", service.confirm(context, prepared.proposalId()).status());
        verifyNoInteractions(executions);
    }

    private SceneDetailResponse scene(Long property, Long version, CapabilityCode capability) {
        return SceneDetailResponse.builder().id(13L).propertyId(property).name("Evening")
                .version(version).active(true).actions(List.of(SceneActionResponse.builder()
                        .id(2L).deviceId(21L).capabilityCode(capability).enabled(true).executionOrder(1).build())).build();
    }
}
