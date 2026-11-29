package com.casahost.backend.ai;

import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.ai.repository.AssistantMutationStateRepository;
import com.casahost.backend.devices.dto.OwnerDeviceResponse;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.execution.service.DeviceExecutionService;
import com.casahost.backend.ml.gateway.MlContracts.AssistantContextDirective;
import com.casahost.backend.ml.gateway.MlContracts.AssistantContextReference;
import com.casahost.backend.ml.gateway.MlContracts.AssistantIntent;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Exercises corrected typed-target merging through Spring's canonical action boundary. */
class AssistantContextualCorrectionExecutionTest {
    @Test
    void hostedShapedExplicitResourceCorrectionOverridesPriorResourceAndExecutesOnlyCorrectedTarget() {
        var authorization = mock(DeviceAuthorizationService.class);
        var execution = mock(DeviceExecutionService.class);
        var repository = mock(AssistantMutationStateRepository.class);
        var runtimeMetrics = mock(AssistantRuntimeMetrics.class);
        var actionMetrics = mock(AssistantActionMetrics.class);
        var audit = mock(AssistantDeviceActionAuditService.class);
        var runtime = new AssistantRuntimeStateService(repository,
                new ObjectMapper().findAndRegisterModules(), runtimeMetrics);
        var service = new AssistantDeviceActionService(authorization, execution, actionMetrics, audit, runtime);

        UUID contextId = UUID.randomUUID();
        UUID conversationId = UUID.randomUUID();
        UUID proposalId = UUID.randomUUID();
        var context = new AssistantToolContextService.ContextRecord(
                contextId, 6L, 5L, Instant.now().plusSeconds(120), "hosted-shaped-correction");
        AssistantStructuredContext structured = AssistantStructuredContext.empty(5L)
                .withIntent(deviceIntent("E2E Bedroom A", "E2E Light B", "TURN_OFF"), 5L);
        // Mirrors the hosted typed plan: explicit replacement lives in the
        // discriminated context_reference; current device_reference may be absent.
        AssistantIntent hostedIntent = new AssistantIntent(
                "DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH", null, null, null,
                null, null, null, List.of(), false, null, "CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("EXPLICIT_RESOURCE", "E2E Light A", null),
                new AssistantContextDirective(true, true, null, true, null));

        AssistantIntent resolved = structured.resolveFollowUp(hostedIntent);
        assertEquals("E2E Bedroom A", resolved.roomReference());
        assertEquals("E2E Light A", resolved.deviceReference());
        assertEquals("TURN_OFF", resolved.requestedAction());
        assertFalse(resolved.needsClarification());

        when(authorization.resolveOwnerPropertyDevices(6L, 5L)).thenReturn(List.of(
                device(101L, "E2E Light A"), device(102L, "E2E Light B")));
        when(repository.findScoped(proposalId, 6L, 5L, contextId)).thenReturn(Optional.empty());
        AtomicReference<AssistantMutationState> savedState = new AtomicReference<>();
        when(repository.save(any(AssistantMutationState.class))).thenAnswer(invocation -> {
            AssistantMutationState state = invocation.getArgument(0);
            savedState.set(state);
            return state;
        });
        when(repository.findByIdForUpdate(proposalId)).thenAnswer(invocation -> Optional.ofNullable(savedState.get()));
        when(execution.executeAssistantCommand(eq(6L), eq(101L), eq("TURN_OFF"), eq("{}"), anyString()))
                .thenReturn(Map.of("status", "SUCCESS", "requestId", "cmd_explicit-correction"));

        var proposal = service.propose(context, new AssistantToolDtos.DeviceActionProposalInput(
                proposalId, conversationId, resolved.roomReference(), resolved.deviceReference(),
                resolved.requestedAction(), resolved.requestedAction(), null,
                Instant.now().plusSeconds(90), "hosted-shaped-correction"));
        assertEquals("PROPOSED", proposal.outcome());
        assertEquals("E2E Light A", proposal.proposal().deviceReference());
        var result = service.confirm(context, proposalId);

        assertEquals("E2E Light A", result.deviceReference());
        verify(authorization, times(2)).resolveOwnerPropertyDevices(6L, 5L);
        verify(execution, times(1)).executeAssistantCommand(eq(6L), eq(101L), eq("TURN_OFF"), eq("{}"), anyString());
        verify(execution, never()).executeAssistantCommand(eq(6L), eq(102L), anyString(), anyString(), anyString());
    }

    @Test
    void correctedTargetIsReResolvedAuthorizedAndExecutedExactlyOnce() {
        var authorization = mock(DeviceAuthorizationService.class);
        var execution = mock(DeviceExecutionService.class);
        var repository = mock(AssistantMutationStateRepository.class);
        var runtimeMetrics = mock(AssistantRuntimeMetrics.class);
        var actionMetrics = mock(AssistantActionMetrics.class);
        var audit = mock(AssistantDeviceActionAuditService.class);
        ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();
        var runtime = new AssistantRuntimeStateService(repository, mapper, runtimeMetrics);
        var service = new AssistantDeviceActionService(authorization, execution, actionMetrics, audit, runtime);

        UUID contextId = UUID.randomUUID();
        UUID conversationId = UUID.randomUUID();
        UUID proposalId = UUID.randomUUID();
        var context = new AssistantToolContextService.ContextRecord(
                contextId, 6L, 5L, Instant.now().plusSeconds(120), "correction-test");
        AssistantStructuredContext structured = AssistantStructuredContext.empty(5L)
                .withIntent(deviceIntent("E2E Bedroom A", "E2E Light A", "TURN_OFF"), 5L);
        AssistantIntent correction = new AssistantIntent(
                "DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH", "E2E Bedroom A", "E2E Light B", null,
                null, null, null, List.of(), false, null, "NO_CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("LAST_RESOLVED_RESOURCE", "E2E Light A", null),
                new AssistantContextDirective(true, true, null, true, null));

        AssistantIntent resolved = structured.resolveFollowUp(correction);
        assertEquals("E2E Light B", resolved.deviceReference());
        assertEquals("TURN_OFF", resolved.requestedAction());
        assertFalse(resolved.needsClarification());

        when(authorization.resolveOwnerPropertyDevices(6L, 5L)).thenReturn(List.of(
                device(101L, "E2E Light A"), device(102L, "E2E Light B")));
        when(repository.findScoped(proposalId, 6L, 5L, contextId)).thenReturn(Optional.empty());
        AtomicReference<AssistantMutationState> savedState = new AtomicReference<>();
        when(repository.save(any(AssistantMutationState.class))).thenAnswer(invocation -> {
            AssistantMutationState state = invocation.getArgument(0);
            savedState.set(state);
            return state;
        });
        when(repository.findByIdForUpdate(proposalId)).thenAnswer(invocation -> Optional.ofNullable(savedState.get()));
        when(execution.executeAssistantCommand(eq(6L), eq(102L), eq("TURN_OFF"), eq("{}"), anyString()))
                .thenReturn(Map.of("status", "SUCCESS", "requestId", "cmd_context-correction"));

        var proposal = service.propose(context, new AssistantToolDtos.DeviceActionProposalInput(
                proposalId, conversationId, resolved.roomReference(), resolved.deviceReference(),
                resolved.requestedAction(), resolved.requestedAction(), null,
                Instant.now().plusSeconds(90), "correction-test"));

        assertEquals("PROPOSED", proposal.outcome());
        assertEquals("E2E Light B", proposal.proposal().deviceReference());
        var result = service.confirm(context, proposalId);

        assertEquals("E2E Light B", result.deviceReference());
        verify(authorization, times(2)).resolveOwnerPropertyDevices(6L, 5L);
        verify(execution, times(1)).executeAssistantCommand(eq(6L), eq(102L), eq("TURN_OFF"), eq("{}"), anyString());
        verify(execution, never()).executeAssistantCommand(eq(6L), eq(101L), anyString(), anyString(), anyString());
    }

    @Test
    void explicitCorrectionDoesNotBecomeAmbiguousThroughDeviceTypeFallback() {
        var authorization = mock(DeviceAuthorizationService.class);
        var execution = mock(DeviceExecutionService.class);
        var repository = mock(AssistantMutationStateRepository.class);
        when(repository.findScoped(any(), anyLong(), anyLong(), any())).thenReturn(Optional.empty());
        when(authorization.resolveOwnerPropertyDevices(6L, 5L)).thenReturn(List.of(
                device(101L, "E2E Light A"), device(102L, "E2E Light B")));
        AssistantDeviceActionService service = service(authorization, execution, repository);

        var proposal = service.propose(context(), proposalInput("E2E Bedroom A", "E2E Light B", "TURN_OFF"));

        assertEquals("PROPOSED", proposal.outcome());
        assertEquals("E2E Light B", proposal.proposal().deviceReference());
        verify(execution, never()).executeAssistantCommand(anyLong(), anyLong(), anyString(), anyString(), anyString());
    }

    @Test
    void sameOperationReResolvesNewAirConditionerAndExecutesOnlyThatTarget() {
        var authorization = mock(DeviceAuthorizationService.class);
        var execution = mock(DeviceExecutionService.class);
        var repository = mock(AssistantMutationStateRepository.class);
        var runtimeMetrics = mock(AssistantRuntimeMetrics.class);
        var actionMetrics = mock(AssistantActionMetrics.class);
        var audit = mock(AssistantDeviceActionAuditService.class);
        ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();
        var runtime = new AssistantRuntimeStateService(repository, mapper, runtimeMetrics);
        var service = new AssistantDeviceActionService(authorization, execution, actionMetrics, audit, runtime);

        UUID contextId = UUID.randomUUID();
        UUID conversationId = UUID.randomUUID();
        UUID proposalId = UUID.randomUUID();
        var context = new AssistantToolContextService.ContextRecord(
                contextId, 6L, 5L, Instant.now().plusSeconds(120), "same-operation-test");
        AssistantStructuredContext structured = AssistantStructuredContext.empty(5L)
                .withIntent(deviceIntent("E2E Bedroom A", "E2E Light A", "TURN_OFF"), 5L);
        AssistantIntent sameOperation = new AssistantIntent(
                "DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH", "E2E Bedroom A", "E2E AC A", null,
                null, null, null, List.of(), false, null, "NO_CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("LAST_RESOLVED_RESOURCE", "E2E Light A", null),
                new AssistantContextDirective(true, true, null, false, null));
        AssistantIntent resolved = structured.resolveFollowUp(sameOperation);
        assertEquals("E2E AC A", resolved.deviceReference());
        assertEquals("TURN_OFF", resolved.requestedAction());

        when(authorization.resolveOwnerPropertyDevices(6L, 5L)).thenReturn(List.of(
                device(101L, "E2E Light A"), airConditioner(103L, "E2E AC A")));
        when(repository.findScoped(proposalId, 6L, 5L, contextId)).thenReturn(Optional.empty());
        AtomicReference<AssistantMutationState> savedState = new AtomicReference<>();
        when(repository.save(any(AssistantMutationState.class))).thenAnswer(invocation -> {
            AssistantMutationState state = invocation.getArgument(0);
            savedState.set(state);
            return state;
        });
        when(repository.findByIdForUpdate(proposalId)).thenAnswer(invocation -> Optional.ofNullable(savedState.get()));
        when(execution.executeAssistantCommand(eq(6L), eq(103L), eq("TURN_OFF"), eq("{}"), anyString()))
                .thenReturn(Map.of("status", "SUCCESS", "requestId", "cmd_same-operation"));

        var proposal = service.propose(context, new AssistantToolDtos.DeviceActionProposalInput(
                proposalId, conversationId, resolved.roomReference(), resolved.deviceReference(),
                resolved.requestedAction(), resolved.requestedAction(), null,
                Instant.now().plusSeconds(90), "same-operation-test"));
        assertEquals("PROPOSED", proposal.outcome());
        var result = service.confirm(context, proposalId);

        assertEquals("E2E AC A", result.deviceReference());
        verify(execution, times(1)).executeAssistantCommand(eq(6L), eq(103L), eq("TURN_OFF"), eq("{}"), anyString());
        verify(execution, never()).executeAssistantCommand(eq(6L), eq(101L), anyString(), anyString(), anyString());
    }

    @Test
    void genericDeviceTypeRemainsAmbiguousAndNeverExecutes() {
        var authorization = mock(DeviceAuthorizationService.class);
        var execution = mock(DeviceExecutionService.class);
        var repository = mock(AssistantMutationStateRepository.class);
        when(repository.findScoped(any(), anyLong(), anyLong(), any())).thenReturn(Optional.empty());
        when(authorization.resolveOwnerPropertyDevices(6L, 5L)).thenReturn(List.of(
                device(101L, "E2E Light A"), device(102L, "E2E Light B")));
        AssistantDeviceActionService service = service(authorization, execution, repository);

        var proposal = service.propose(context(), proposalInput("E2E Bedroom A", "light", "TURN_OFF"));

        assertEquals("AMBIGUOUS", proposal.outcome());
        assertEquals(2, proposal.candidates().size());
        verify(repository, never()).save(any(AssistantMutationState.class));
        verify(execution, never()).executeAssistantCommand(anyLong(), anyLong(), anyString(), anyString(), anyString());
    }

    @Test
    void correctedResourceOutsideAuthorizedPropertyProjectionIsRejected() {
        var authorization = mock(DeviceAuthorizationService.class);
        var execution = mock(DeviceExecutionService.class);
        var repository = mock(AssistantMutationStateRepository.class);
        when(repository.findScoped(any(), anyLong(), anyLong(), any())).thenReturn(Optional.empty());
        // The corrected resource is deliberately absent from the authorized
        // owner/property projection, regardless of whether it exists elsewhere.
        when(authorization.resolveOwnerPropertyDevices(6L, 5L)).thenReturn(List.of(device(101L, "E2E Light A")));
        AssistantDeviceActionService service = service(authorization, execution, repository);

        var proposal = service.propose(context(), proposalInput("E2E Bedroom A", "E2E Light B", "TURN_OFF"));

        assertEquals("NOT_FOUND", proposal.outcome());
        verify(repository, never()).save(any(AssistantMutationState.class));
        verify(execution, never()).executeAssistantCommand(anyLong(), anyLong(), anyString(), anyString(), anyString());
    }

    @Test
    void reusedBrightnessOperationIsRejectedForAirConditioner() {
        var authorization = mock(DeviceAuthorizationService.class);
        var execution = mock(DeviceExecutionService.class);
        var repository = mock(AssistantMutationStateRepository.class);
        when(repository.findScoped(any(), anyLong(), anyLong(), any())).thenReturn(Optional.empty());
        when(authorization.resolveOwnerPropertyDevices(6L, 5L)).thenReturn(List.of(
                OwnerDeviceResponse.builder().id(201L).displayName("E2E AC A").roomName("E2E Bedroom A")
                        .deviceType(DeviceType.AIR_CONDITIONER).canView(true).canControl(true)
                        .allowedCommands(List.of("TURN_ON", "TURN_OFF", "SET_TEMPERATURE"))
                        .technicalCapabilities(List.of("TURN_ON", "TURN_OFF", "SET_TEMPERATURE")).build()));
        AssistantDeviceActionService service = service(authorization, execution, repository);

        var proposal = service.propose(context(), new AssistantToolDtos.DeviceActionProposalInput(
                UUID.randomUUID(), UUID.randomUUID(), "E2E Bedroom A", "E2E AC A", "SET_BRIGHTNESS",
                "SET_BRIGHTNESS", 42, Instant.now().plusSeconds(90), "incompatible-reuse"));

        assertEquals("BLOCKED", proposal.outcome());
        assertTrue(proposal.message().contains("CAPABILITY_NOT_SUPPORTED"));
        verify(repository, never()).save(any(AssistantMutationState.class));
        verify(execution, never()).executeAssistantCommand(anyLong(), anyLong(), anyString(), anyString(), anyString());
    }

    @Test
    void doorUnlockRemainsBlockedBeforeCanonicalExecution() {
        var authorization = mock(DeviceAuthorizationService.class);
        var execution = mock(DeviceExecutionService.class);
        var repository = mock(AssistantMutationStateRepository.class);
        AssistantDeviceActionService service = service(authorization, execution, repository);

        var proposal = service.propose(context(), proposalInput("Front Entry", "Front Door", "UNLOCK"));

        assertEquals("BLOCKED", proposal.outcome());
        verifyNoInteractions(execution);
        verify(authorization, never()).resolveOwnerPropertyDevices(anyLong(), anyLong());
        verify(repository, never()).save(any(AssistantMutationState.class));
    }

    private static AssistantIntent deviceIntent(String room, String device, String action) {
        return new AssistantIntent("DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH", room, device, null,
                action, null, null, List.of(), false, null, "NO_CONFIRMATION_REQUIRED", false, null);
    }

    private static OwnerDeviceResponse device(long id, String name) {
        return OwnerDeviceResponse.builder().id(id).displayName(name).roomName("E2E Bedroom A")
                .deviceType(DeviceType.LIGHT).canView(true).canControl(true)
                .allowedCommands(List.of("TURN_ON", "TURN_OFF"))
                .technicalCapabilities(List.of("TURN_ON", "TURN_OFF")).build();
    }

    private static OwnerDeviceResponse airConditioner(long id, String name) {
        return OwnerDeviceResponse.builder().id(id).displayName(name).roomName("E2E Bedroom A")
                .deviceType(DeviceType.AIR_CONDITIONER).canView(true).canControl(true)
                .allowedCommands(List.of("TURN_ON", "TURN_OFF", "SET_TEMPERATURE"))
                .technicalCapabilities(List.of("TURN_ON", "TURN_OFF", "SET_TEMPERATURE")).build();
    }

    private static AssistantDeviceActionService service(DeviceAuthorizationService authorization,
                                                        DeviceExecutionService execution,
                                                        AssistantMutationStateRepository repository) {
        return new AssistantDeviceActionService(authorization, execution,
                mock(AssistantActionMetrics.class), mock(AssistantDeviceActionAuditService.class),
                new AssistantRuntimeStateService(repository, new ObjectMapper().findAndRegisterModules(),
                        mock(AssistantRuntimeMetrics.class)));
    }

    private static AssistantToolContextService.ContextRecord context() {
        return new AssistantToolContextService.ContextRecord(
                UUID.randomUUID(), 6L, 5L, Instant.now().plusSeconds(120), "correction-test");
    }

    private static AssistantToolDtos.DeviceActionProposalInput proposalInput(String room, String device, String action) {
        return new AssistantToolDtos.DeviceActionProposalInput(UUID.randomUUID(), UUID.randomUUID(), room, device,
                action, action, null, Instant.now().plusSeconds(90), "correction-test");
    }
}
