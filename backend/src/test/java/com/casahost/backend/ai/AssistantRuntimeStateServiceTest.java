package com.casahost.backend.ai;

import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.ai.repository.AssistantMutationStateRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class AssistantRuntimeStateServiceTest {
    @Test
    void typedProposalReloadsFromRepositoryAfterServiceInstanceReplacement() {
        AssistantMutationStateRepository repository = mock(AssistantMutationStateRepository.class);
        AssistantRuntimeMetrics metrics = mock(AssistantRuntimeMetrics.class);
        ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();
        when(repository.save(any(AssistantMutationState.class))).thenAnswer(invocation -> invocation.getArgument(0));
        UUID id = UUID.randomUUID();
        UUID context = UUID.randomUUID();
        UUID conversation = UUID.randomUUID();
        Instant expires = Instant.now().plusSeconds(120);
        AssistantRuntimeStateService first = new AssistantRuntimeStateService(repository, mapper, metrics);
        AssistantMutationState persisted = first.put("DEVICE", id, 7L, 11L, context, conversation, "PROPOSED", expires, "device:" + id, new Fixture("salon", "light", "TURN_OFF"));
        when(repository.findScoped(id, 7L, 11L, context)).thenReturn(Optional.of(persisted));

        AssistantRuntimeStateService afterRestart = new AssistantRuntimeStateService(repository, mapper, metrics);
        Fixture restored = afterRestart.readPayload(afterRestart.scoped(id, 7L, 11L, context).orElseThrow(), Fixture.class);
        assertEquals(expires, persisted.getExpiresAt());
        assertEquals("salon", restored.room());
        assertEquals("TURN_OFF", restored.action());
        verify(repository, times(1)).save(any(AssistantMutationState.class));
    }

    @Test
    void rejectsUnboundedRuntimePayloads() {
        AssistantMutationStateRepository repository = mock(AssistantMutationStateRepository.class);
        AssistantRuntimeStateService service = new AssistantRuntimeStateService(repository, new ObjectMapper(), mock(AssistantRuntimeMetrics.class));
        String oversized = "x".repeat(65_000);
        assertThrows(RuntimeException.class, () -> service.put("DEVICE", UUID.randomUUID(), 1L, 1L, UUID.randomUUID(), UUID.randomUUID(), "PROPOSED", Instant.now().plusSeconds(60), "device:test", oversized));
        verify(repository, never()).save(any());
    }

    private record Fixture(String room, String device, String action) { }
}
