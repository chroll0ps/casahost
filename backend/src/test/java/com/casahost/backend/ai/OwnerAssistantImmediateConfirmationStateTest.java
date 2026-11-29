package com.casahost.backend.ai;

import com.casahost.backend.execution.service.DeviceSseEmitterService;
import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.ai.repository.AssistantMutationStateRepository;
import com.casahost.backend.ai.repository.AssistantConversationStateRepository;
import com.casahost.backend.devices.dto.OwnerDeviceResponse;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.execution.service.DeviceExecutionService;
import com.casahost.backend.ml.gateway.MlContracts.AssistantIntent;
import com.casahost.backend.ml.gateway.MlContracts.AssistantContextReference;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class OwnerAssistantImmediateConfirmationStateTest {
    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "ENGLISH|Please apply the requested change to the indexed item.",
            "FRENCH|Applique le changement demandé à la référence indiquée.",
            "ARABIC|نفذ التغيير المطلوب على العنصر المحدد.",
            "DARIJA_ARABIC|دير التغيير المطلوب للعنصر المحدد.",
            "DARIJA_LATIN|3afak tnffed loperation l element li m3ellem.",
            "DARIJA_MIXED_FRENCH|3afak applique la modification l element li m3ellem."
    })
    void typedOrdinalActionResolvesAndExecutesOnlyTheIndexedAuthorizedResource(
            String language, String currentTurnText) throws Exception {
        AssistantToolContextService contexts = mock(AssistantToolContextService.class);
        AssistantReadOnlyService reads = mock(AssistantReadOnlyService.class);
        AssistantCreationService creations = mock(AssistantCreationService.class);
        AssistantWorkflowService workflows = mock(AssistantWorkflowService.class);
        AssistantMixedWorkflowService mixed = mock(AssistantMixedWorkflowService.class);
        OwnerPropertyAccessService propertyAccess = mock(OwnerPropertyAccessService.class);
        DeviceSseEmitterService realtime = mock(DeviceSseEmitterService.class);
        com.casahost.backend.common.security.AuthRateLimiter rateLimiter = mock(com.casahost.backend.common.security.AuthRateLimiter.class);
        AssistantRuntimeMetrics runtimeMetrics = mock(AssistantRuntimeMetrics.class);
        AssistantSemanticPlanningGateway semantic = mock(AssistantSemanticPlanningGateway.class);

        DeviceAuthorizationService authorization = mock(DeviceAuthorizationService.class);
        DeviceExecutionService execution = mock(DeviceExecutionService.class);
        AssistantMutationStateRepository repository = mock(AssistantMutationStateRepository.class);
        AssistantActionMetrics actionMetrics = mock(AssistantActionMetrics.class);
        AssistantDeviceActionAuditService audit = mock(AssistantDeviceActionAuditService.class);
        ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();
        AssistantRuntimeStateService actionRuntime = new AssistantRuntimeStateService(
                repository, mapper, mock(AssistantRuntimeMetrics.class));
        AssistantDeviceActionService actions = new AssistantDeviceActionService(
                authorization, execution, actionMetrics, audit, actionRuntime);

        UUID conversationId = UUID.randomUUID();
        UUID contextId = UUID.randomUUID();
        var toolContext = new AssistantToolContextService.ContextRecord(
                contextId, 6L, 5L, Instant.now().plusSeconds(120), "ordinal-action-local-e2e");
        when(reads.exactAuthorizedDeviceRoom(toolContext, "E2E Light A")).thenReturn("E2E Bedroom A");
        when(authorization.resolveOwnerPropertyDevices(6L, 5L)).thenReturn(List.of(
                fixtureDevice(101L, "E2E AC A", DeviceType.AIR_CONDITIONER,
                        List.of("TURN_ON", "TURN_OFF", "SET_TEMPERATURE")),
                fixtureDevice(102L, "E2E Curtain A", DeviceType.CURTAIN,
                        List.of("OPEN", "CLOSE", "SET_POSITION")),
                fixtureDevice(103L, "E2E Light A", DeviceType.LIGHT,
                        List.of("TURN_ON", "TURN_OFF", "SET_BRIGHTNESS")),
                fixtureDevice(104L, "E2E Light B", DeviceType.LIGHT,
                        List.of("TURN_ON", "TURN_OFF")),
                fixtureDevice(105L, "E2E Office Light A", DeviceType.LIGHT,
                        List.of("TURN_ON", "TURN_OFF"))));

        AtomicReference<AssistantMutationState> savedState = new AtomicReference<>();
        when(repository.findScoped(any(UUID.class), eq(6L), eq(5L), eq(contextId))).thenReturn(Optional.empty());
        when(repository.save(any(AssistantMutationState.class))).thenAnswer(invocation -> {
            AssistantMutationState state = invocation.getArgument(0);
            savedState.set(state);
            return state;
        });
        when(repository.findByIdForUpdate(any(UUID.class))).thenAnswer(invocation -> Optional.ofNullable(savedState.get()));
        when(execution.executeAssistantCommand(eq(6L), eq(103L), eq("TURN_OFF"), eq("{}"), anyString()))
                .thenReturn(Map.of("status", "SUCCESS", "requestId", "cmd_ordinal_action_local"));

        var controller = new OwnerAssistantController(contexts, reads, actions, creations, workflows, mixed,
                propertyAccess, realtime, rateLimiter, mock(AssistantRuntimeStateService.class),
                mock(AssistantConversationStateRepository.class), runtimeMetrics, semantic, mapper);

        AssistantStructuredContext structured = AssistantStructuredContext.empty(5L)
                .withIntent(new AssistantIntent("DEVICE_QUERY", language, language, null,
                        null, null, null, null, null, List.of(), false, null,
                        "NO_CONFIRMATION_REQUIRED", false, null), 5L)
                .withResultSet(List.of("E2E AC A", "E2E Curtain A", "E2E Light A", "E2E Light B",
                        "E2E Office Light A"), 5L);
        Object conversation = privateConversation(conversationId, 6L, 5L, contextId, structured);
        AssistantIntent providerPlan = new AssistantIntent("DEVICE_ACTION_REQUEST", language, language,
                null, null, null, "TURN_OFF", null, null, List.of(), false, null,
                "CONFIRMATION_REQUIRED", false, null,
                new AssistantContextReference("LAST_RESULT_ITEM", null, 3), null);

        Method route = OwnerAssistantController.class.getDeclaredMethod("routeSemantic",
                AssistantToolContextService.ContextRecord.class, UUID.class, String.class,
                AssistantIntent.class, conversation.getClass());
        route.setAccessible(true);
        var response = (OwnerAssistantController.Presentation) route.invoke(controller, toolContext,
                conversationId, currentTurnText, providerPlan, conversation);

        assertEquals("DEVICE_ACTION_RESULT", response.type(), response.message() + " " + response.metadata());
        assertEquals(language, AssistantLanguagePolicy.detect(response.message()), response.message());
        assertFalse(response.message().contains("103"));
        assertEquals(AssistantConfirmationPolicyV3.Decision.NO_CONFIRMATION_REQUIRED,
                AssistantConfirmationPolicyV3.classifyDevice("TURN_OFF", false, false));
        AssistantStructuredContext after = privateContextSnapshot(conversation);
        assertEquals("E2E Light A", after.lastDeviceReference());
        assertNull(after.pendingProposalId());
        assertNull(after.pendingKind());
        assertNull(after.pendingConfirmationState());
        verify(authorization, times(2)).resolveOwnerPropertyDevices(6L, 5L);
        verify(execution, times(1)).executeAssistantCommand(eq(6L), eq(103L), eq("TURN_OFF"), eq("{}"), anyString());
        for (long id : List.of(101L, 102L, 104L, 105L)) {
            verify(execution, never()).executeAssistantCommand(eq(6L), eq(id), anyString(), anyString(), anyString());
        }
    }

    @Test
    void completedLowRiskActionClearsItsTemporaryPendingConfirmation() throws Exception {
        AssistantToolContextService contexts = mock(AssistantToolContextService.class);
        AssistantReadOnlyService reads = mock(AssistantReadOnlyService.class);
        AssistantDeviceActionService actions = mock(AssistantDeviceActionService.class);
        AssistantCreationService creations = mock(AssistantCreationService.class);
        AssistantWorkflowService workflows = mock(AssistantWorkflowService.class);
        AssistantMixedWorkflowService mixed = mock(AssistantMixedWorkflowService.class);
        OwnerPropertyAccessService propertyAccess = mock(OwnerPropertyAccessService.class);
        DeviceSseEmitterService realtime = mock(DeviceSseEmitterService.class);
        com.casahost.backend.common.security.AuthRateLimiter rateLimiter = mock(com.casahost.backend.common.security.AuthRateLimiter.class);
        AssistantRuntimeStateService runtime = mock(AssistantRuntimeStateService.class);
        AssistantRuntimeMetrics metrics = mock(AssistantRuntimeMetrics.class);
        AssistantSemanticPlanningGateway semantic = mock(AssistantSemanticPlanningGateway.class);
        var controller = new OwnerAssistantController(contexts, reads, actions, creations, workflows, mixed,
                propertyAccess, realtime, rateLimiter, runtime,
                mock(com.casahost.backend.ai.repository.AssistantConversationStateRepository.class),
                metrics, semantic, new ObjectMapper().findAndRegisterModules());

        UUID conversationId = UUID.randomUUID();
        UUID contextId = UUID.randomUUID();
        var toolContext = new AssistantToolContextService.ContextRecord(
                contextId, 6L, 5L, Instant.now().plusSeconds(120), "immediate-context-state");
        when(reads.exactAuthorizedDeviceRoom(toolContext, "E2E Light B")).thenReturn("Bedroom");
        when(actions.propose(eq(toolContext), any())).thenAnswer(invocation -> {
            AssistantToolDtos.DeviceActionProposalInput input = invocation.getArgument(1);
            var view = new AssistantToolDtos.DeviceActionProposalView(input.proposalId(), conversationId,
                    "Bedroom", "E2E Light B", "TURN_OFF", "TURN_OFF", null,
                    "CONFIRMATION_REQUIRED", input.expiresAt(), AssistantConfirmationPolicyV3.VERSION);
            return new AssistantToolDtos.DeviceActionProposalEnvelope("r15.5", "PROPOSED", view, List.of(), null);
        });
        when(actions.confirm(eq(toolContext), any(UUID.class))).thenAnswer(invocation -> {
            UUID proposalId = invocation.getArgument(1);
            return new AssistantToolDtos.DeviceActionResult(proposalId, "logical-command", "DEVICE_CONFIRMED",
                    "E2E Light B", "TURN_OFF", null, "SUCCESS", "DEVICE_CONFIRMED", Instant.now(), "test");
        });

        AssistantStructuredContext before = AssistantStructuredContext.empty(5L)
                .withIntent(new AssistantIntent("DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH", "Bedroom",
                        "E2E Light B", null, "TURN_OFF", null, null, List.of(), false, null,
                        "NO_CONFIRMATION_REQUIRED", false, null), 5L)
                .withPending("stale-or-temporary", "DEVICE", Instant.now().plusSeconds(120), 5L);
        Object conversation = privateConversation(conversationId, 6L, 5L, contextId, before);

        Method actionMethod = OwnerAssistantController.class.getDeclaredMethod("semanticDevicePresentation",
                AssistantToolContextService.ContextRecord.class, UUID.class, AssistantIntent.class,
                conversation.getClass());
        actionMethod.setAccessible(true);
        var response = (OwnerAssistantController.Presentation) actionMethod.invoke(controller, toolContext,
                conversationId, new AssistantIntent("DEVICE_ACTION_REQUEST", "ENGLISH", "ENGLISH", "Bedroom",
                        "E2E Light B", null, "TURN_OFF", null, null, List.of(), false, null,
                        "CONFIRMATION_REQUIRED", false, null), conversation);

        assertEquals("DEVICE_ACTION_RESULT", response.type());
        assertTrue(response.message().contains("completed"));
        AssistantStructuredContext after = privateContextSnapshot(conversation);
        assertNull(after.pendingProposalId());
        assertNull(after.pendingKind());
        assertNull(after.pendingConfirmationState());
        assertEquals(AssistantConfirmationPolicyV3.Decision.NO_CONFIRMATION_REQUIRED,
                AssistantConfirmationPolicyV3.classifyDevice("TURN_OFF", false, false));
        verify(actions, times(1)).confirm(eq(toolContext), any(UUID.class));
    }

    @Test
    void acceptedButUnconfirmedCommandUsesPendingOwnerLanguageAndRetainsRequestId() throws Exception {
        AssistantToolContextService contexts = mock(AssistantToolContextService.class);
        AssistantReadOnlyService reads = mock(AssistantReadOnlyService.class);
        AssistantDeviceActionService actions = mock(AssistantDeviceActionService.class);
        AssistantCreationService creations = mock(AssistantCreationService.class);
        AssistantWorkflowService workflows = mock(AssistantWorkflowService.class);
        AssistantMixedWorkflowService mixed = mock(AssistantMixedWorkflowService.class);
        OwnerPropertyAccessService propertyAccess = mock(OwnerPropertyAccessService.class);
        DeviceSseEmitterService realtime = mock(DeviceSseEmitterService.class);
        com.casahost.backend.common.security.AuthRateLimiter rateLimiter = mock(com.casahost.backend.common.security.AuthRateLimiter.class);
        AssistantRuntimeStateService runtime = mock(AssistantRuntimeStateService.class);
        AssistantRuntimeMetrics metrics = mock(AssistantRuntimeMetrics.class);
        AssistantSemanticPlanningGateway semantic = mock(AssistantSemanticPlanningGateway.class);
        ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();
        var controller = new OwnerAssistantController(contexts, reads, actions, creations, workflows, mixed,
                propertyAccess, realtime, rateLimiter, runtime,
                mock(AssistantConversationStateRepository.class), metrics, semantic, mapper);

        UUID conversationId = UUID.randomUUID();
        UUID contextId = UUID.randomUUID();
        var toolContext = new AssistantToolContextService.ContextRecord(
                contextId, 6L, 5L, Instant.now().plusSeconds(120), "pending-command-language");
        when(reads.exactAuthorizedDeviceRoom(toolContext, "E2E Light B")).thenReturn("Bedroom");
        when(actions.propose(eq(toolContext), any())).thenAnswer(invocation -> {
            AssistantToolDtos.DeviceActionProposalInput input = invocation.getArgument(1);
            var view = new AssistantToolDtos.DeviceActionProposalView(input.proposalId(), conversationId,
                    "Bedroom", "E2E Light B", "TURN_OFF", "TURN_OFF", null,
                    "CONFIRMATION_REQUIRED", input.expiresAt(), AssistantConfirmationPolicyV3.VERSION);
            return new AssistantToolDtos.DeviceActionProposalEnvelope("r15.5", "PROPOSED", view, List.of(), null);
        });
        when(actions.confirm(eq(toolContext), any(UUID.class))).thenReturn(
                new AssistantToolDtos.DeviceActionResult(UUID.randomUUID(), "cmd-pending-42", "COMMAND_PENDING",
                        "E2E Light B", "TURN_OFF", null, "SENT", "COMMAND_PENDING", Instant.now(), "test"));
        AssistantIntent pendingIntent = new AssistantIntent("DEVICE_ACTION_REQUEST", "FRENCH", "FRENCH", "Bedroom",
                        "E2E Light B", null, "TURN_OFF", null, null, List.of(), false, null,
                        "NO_CONFIRMATION_REQUIRED", false, null);
        AssistantStructuredContext structured = AssistantStructuredContext.empty(5L).withIntent(pendingIntent, 5L);
        Object conversation = privateConversation(conversationId, 6L, 5L, contextId, structured);
        Method actionMethod = OwnerAssistantController.class.getDeclaredMethod("semanticDevicePresentation",
                AssistantToolContextService.ContextRecord.class, UUID.class, AssistantIntent.class,
                conversation.getClass());
        actionMethod.setAccessible(true);

        var response = (OwnerAssistantController.Presentation) actionMethod.invoke(controller, toolContext,
                conversationId, pendingIntent, conversation);

        assertEquals("DEVICE_ACTION_PENDING", response.type());
        assertEquals("La commande a été envoyée. J’attends la confirmation de l’appareil.", response.message());
        assertFalse(response.message().contains("completed"));
        assertEquals("cmd-pending-42", ((Map<?, ?>) response.metadata().get("deviceResult")).get("requestId"));
        assertNull(privateContextSnapshot(conversation).pendingConfirmationState());
        verify(actions).confirm(eq(toolContext), any(UUID.class));
    }

    private static Object privateConversation(UUID id, Long owner, Long property, UUID context,
                                              AssistantStructuredContext structured) throws Exception {
        Class<?> holderType = Class.forName(OwnerAssistantController.class.getName() + "$ContextHolder");
        Constructor<?> holderConstructor = holderType.getDeclaredConstructor(AssistantStructuredContext.class);
        holderConstructor.setAccessible(true);
        Object holder = holderConstructor.newInstance(structured);
        Class<?> conversationType = Class.forName(OwnerAssistantController.class.getName() + "$Conversation");
        Constructor<?> conversationConstructor = conversationType.getDeclaredConstructor(UUID.class, Long.class,
                Long.class, UUID.class, Instant.class, List.class, holderType);
        conversationConstructor.setAccessible(true);
        return conversationConstructor.newInstance(id, owner, property, context, Instant.now(), List.of(), holder);
    }

    private static AssistantStructuredContext privateContextSnapshot(Object conversation) throws Exception {
        Method holderAccessor = conversation.getClass().getDeclaredMethod("structuredContext");
        holderAccessor.setAccessible(true);
        Object holder = holderAccessor.invoke(conversation);
        Method snapshot = holder.getClass().getDeclaredMethod("snapshot");
        snapshot.setAccessible(true);
        return (AssistantStructuredContext) snapshot.invoke(holder);
    }

    private static OwnerDeviceResponse device(long id, String name) {
        return OwnerDeviceResponse.builder().id(id).displayName(name).roomName("E2E Bedroom A")
                .deviceType(DeviceType.LIGHT).canView(true).canControl(true)
                .allowedCommands(List.of("TURN_ON", "TURN_OFF"))
                .technicalCapabilities(List.of("TURN_ON", "TURN_OFF")).build();
    }

    private static OwnerDeviceResponse fixtureDevice(long id, String name, DeviceType type, List<String> commands) {
        return OwnerDeviceResponse.builder().id(id).displayName(name).roomName("E2E Bedroom A")
                .deviceType(type).canView(true).canControl(true)
                .allowedCommands(commands).technicalCapabilities(commands).build();
    }
}
