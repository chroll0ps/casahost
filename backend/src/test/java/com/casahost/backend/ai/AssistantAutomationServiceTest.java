package com.casahost.backend.ai;

import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.ml.gateway.MlContracts.AutomationSpec;
import com.casahost.backend.rules.dto.CreateRuleRequest;
import com.casahost.backend.rules.dto.RuleDetailResponse;
import com.casahost.backend.rules.dto.UpdateRuleRequest;
import com.casahost.backend.rules.entity.RuleComparisonOperator;
import com.casahost.backend.rules.entity.RuleTriggerType;
import com.casahost.backend.rules.service.RuleService;
import com.casahost.backend.scenes.service.SceneService;
import com.casahost.backend.scenes.dto.SceneDetailResponse;
import com.casahost.backend.scenes.dto.SceneActionResponse;
import com.casahost.backend.devices.entity.CapabilityCode;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AssistantAutomationServiceTest {
    private final RuleService rules = mock(RuleService.class);
    private final SceneService scenes = mock(SceneService.class);
    private final ControllableDeviceRepository devices = mock(ControllableDeviceRepository.class);
    private final AssistantRuntimeStateService runtime = mock(AssistantRuntimeStateService.class);
    private final ObjectMapper mapper = new ObjectMapper();
    private final AssistantAutomationService service = new AssistantAutomationService(rules, scenes, devices, runtime, mapper);
    private final AssistantToolContextService.ContextRecord context = new AssistantToolContextService.ContextRecord(
            UUID.randomUUID(), 7L, 5L, Instant.now().plusSeconds(300), null);

    private void permittedScene() {
        when(scenes.get(7L, 12L)).thenReturn(SceneDetailResponse.builder().id(12L).propertyId(5L)
                .active(true).actions(java.util.List.of(SceneActionResponse.builder()
                        .id(1L).deviceId(19L).capabilityCode(CapabilityCode.TURN_OFF).enabled(true).build())).build());
    }

    @Test
    void createIsReadOnlyUntilConfirmationThenCallsCanonicalRuleServiceOnce() {
        permittedScene();
        AutomationSpec spec = new AutomationSpec("Warm room", "scene:12", "device:18",
                "TELEMETRY_THRESHOLD", "temperature", "GT", 28, null, 30, true);
        var proposal = service.propose(context, UUID.randomUUID(), "CREATE", null, spec);
        assertEquals(5L, proposal.draft().getPropertyId());
        assertEquals(12L, proposal.draft().getSceneId());
        assertEquals(18L, proposal.draft().getSourceDeviceId());
        verify(rules).validateDraft(eq(7L), isNull(), any(CreateRuleRequest.class));
        verify(rules, never()).create(any(), any());

        AssistantMutationState state = state(proposal);
        when(rules.create(eq(7L), any(CreateRuleRequest.class))).thenReturn(rule(5L, 2L, true));
        var result = service.confirm(context, proposal.proposalId());
        assertEquals("COMPLETED", result.status());
        assertEquals("automation:42", result.automationReference());
        verify(rules, times(1)).create(eq(7L), any(CreateRuleRequest.class));
        verify(runtime).update(state, "COMPLETED", result);
        when(runtime.readResult(state, AssistantAutomationService.Result.class)).thenReturn(result);
        assertEquals(result, service.confirm(context, proposal.proposalId()));
        verify(rules, times(1)).create(eq(7L), any(CreateRuleRequest.class));
    }

    @Test
    void updateAndEnableRequireVersionBoundConfirmation() {
        permittedScene();
        when(rules.get(7L, 42L)).thenReturn(rule(5L, 1L, false));
        AutomationSpec patch = new AutomationSpec("Updated rule", null, null, null, null,
                null, null, null, null, null);
        var proposal = service.propose(context, UUID.randomUUID(), "UPDATE", 42L, patch);
        assertEquals("Updated rule", proposal.draft().getName());
        verify(rules, never()).update(any(), any(), any());
        AssistantMutationState state = state(proposal);
        when(rules.update(eq(7L), eq(42L), any(UpdateRuleRequest.class))).thenReturn(rule(5L, 2L, false));
        service.confirm(context, proposal.proposalId());
        var captured = org.mockito.ArgumentCaptor.forClass(UpdateRuleRequest.class);
        verify(rules).update(eq(7L), eq(42L), captured.capture());
        assertEquals(1L, captured.getValue().getVersion());
        assertEquals("Updated rule", captured.getValue().getName());
        assertNull(captured.getValue().getConditionTree());
        var enabled = service.propose(context, UUID.randomUUID(), "ENABLE", 42L, null);
        assertTrue(enabled.draft().getEnabled());
    }

    @Test
    void foreignRuleAndStaleVersionFailWithoutMutation() {
        when(rules.get(7L, 42L)).thenReturn(rule(6L, 1L, false));
        assertThrows(RuntimeException.class, () -> service.propose(context, UUID.randomUUID(), "DISABLE", 42L, null));
        verify(rules, never()).update(any(), any(), any());
        when(rules.get(7L, 42L)).thenReturn(rule(5L, 2L, false));
        var stale = new AssistantAutomationService.Proposal(UUID.randomUUID(), UUID.randomUUID(), 5L,
                "DELETE", 42L, 1L, null, Instant.now().plusSeconds(120));
        state(stale);
        assertThrows(RuntimeException.class, () -> service.confirm(context, stale.proposalId()));
        verify(rules, never()).archive(any(), any());
    }

    @Test
    void cancellationAndUnsupportedCombinationNeverPersist() {
        assertThrows(RuntimeException.class, () -> service.propose(context, UUID.randomUUID(), "UPDATE", 42L,
                new AutomationSpec(null, null, null, null, null, null, null, null, null, null)));
        when(rules.get(7L, 42L)).thenReturn(rule(5L, 1L, true));
        var proposal = service.propose(context, UUID.randomUUID(), "DELETE", 42L, null);
        AssistantMutationState state = state(proposal);
        var cancelled = service.cancel(context, proposal.proposalId());
        assertEquals("CANCELLED", cancelled.status());
        when(runtime.readResult(state, AssistantAutomationService.Result.class)).thenReturn(cancelled);
        assertEquals("CANCELLED", service.confirm(context, proposal.proposalId()).status());
        verify(rules, never()).archive(any(), any());
    }

    @Test
    void automationCannotIndirectlyRunBlockedSceneAction() {
        when(scenes.get(7L, 12L)).thenReturn(SceneDetailResponse.builder().id(12L).propertyId(5L)
                .active(true).actions(java.util.List.of(SceneActionResponse.builder()
                        .id(2L).deviceId(19L).capabilityCode(CapabilityCode.UNLOCK).enabled(true).build())).build());
        AutomationSpec spec = new AutomationSpec("Unsafe", "scene:12", "device:18",
                "TELEMETRY_THRESHOLD", "temperature", "GT", 28, null, 30, true);
        assertThrows(RuntimeException.class, () -> service.propose(context, UUID.randomUUID(), "CREATE", null, spec));
        verify(runtime, never()).put(any(), any(), any(), any(), any(), any(), any(), any(), any(), any());
        verify(rules, never()).create(any(), any());
    }

    @Test
    void disableAndDeleteUseCanonicalRuleMutationsOnlyAfterConfirmation() {
        when(rules.get(7L, 42L)).thenReturn(rule(5L, 1L, true));
        var disable = service.propose(context, UUID.randomUUID(), "DISABLE", 42L, null);
        assertFalse(disable.draft().getEnabled());
        verify(rules, never()).update(any(), any(), any());
        state(disable);
        when(rules.update(eq(7L), eq(42L), any(UpdateRuleRequest.class))).thenReturn(rule(5L, 2L, false));
        assertEquals("COMPLETED", service.confirm(context, disable.proposalId()).status());
        verify(rules).update(eq(7L), eq(42L), argThat(request -> !request.getEnabled()));

        when(rules.get(7L, 42L)).thenReturn(rule(5L, 2L, false));
        var delete = service.propose(context, UUID.randomUUID(), "DELETE", 42L, null);
        verify(rules, never()).archive(any(), any());
        AssistantMutationState deleteState = state(delete);
        var deleted = service.confirm(context, delete.proposalId());
        assertEquals("COMPLETED", deleted.status());
        verify(rules, times(1)).archive(7L, 42L);
        when(runtime.readResult(deleteState, AssistantAutomationService.Result.class)).thenReturn(deleted);
        service.confirm(context, delete.proposalId());
        verify(rules, times(1)).archive(7L, 42L);
    }

    @Test
    void expiredProposalCannotMutate() {
        UUID id = UUID.randomUUID();
        var expired = new AssistantAutomationService.Proposal(id, UUID.randomUUID(), 5L,
                "DELETE", 42L, 1L, null, Instant.now().minusSeconds(1));
        state(expired);
        assertEquals("EXPIRED", service.confirm(context, id).status());
        verify(rules, never()).archive(any(), any());
    }

    private AssistantMutationState state(AssistantAutomationService.Proposal proposal) {
        AssistantMutationState state = mock(AssistantMutationState.class);
        when(runtime.requireForUpdate(proposal.proposalId(), 7L, 5L, context.contextId())).thenReturn(state);
        when(state.getKind()).thenReturn("AUTOMATION");
        when(state.getStatus()).thenReturn("PROPOSED");
        when(state.getExpiresAt()).thenReturn(proposal.expiresAt());
        when(runtime.readPayload(state, AssistantAutomationService.Proposal.class)).thenReturn(proposal);
        return state;
    }

    private RuleDetailResponse rule(Long property, Long version, boolean enabled) {
        return RuleDetailResponse.builder().id(42L).propertyId(property).sceneId(12L).sourceDeviceId(18L)
                .name("Warm room").enabled(enabled).triggerType(RuleTriggerType.TELEMETRY_THRESHOLD)
                .sourceField("temperature").comparisonOperator(RuleComparisonOperator.GT)
                .comparisonValue(mapper.valueToTree(28)).cooldownSeconds(30).version(version).build();
    }
}
