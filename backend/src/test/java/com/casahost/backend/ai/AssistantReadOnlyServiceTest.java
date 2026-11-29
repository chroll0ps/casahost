package com.casahost.backend.ai;

import com.casahost.backend.devices.dto.OwnerDeviceResponse;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.entity.DeviceType;
import com.casahost.backend.ai.AssistantToolDtos.DeviceView;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.rooms.entity.Room;
import com.casahost.backend.rooms.repository.RoomRepository;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.time.Instant;
import com.casahost.backend.schedules.dto.ScheduleSummaryResponse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertIterableEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AssistantReadOnlyServiceTest {

    @Test
    void persistentDetailReadsRejectForeignPropertyEvenAfterCanonicalLookup() {
        OwnerPropertyAccessService access = mock(OwnerPropertyAccessService.class);
        RoomRepository rooms = mock(RoomRepository.class);
        var devices = mock(com.casahost.backend.devices.repository.ControllableDeviceRepository.class);
        DeviceAuthorizationService authorization = mock(DeviceAuthorizationService.class);
        var states = mock(com.casahost.backend.execution.repository.DeviceOperationalStateRepository.class);
        var schedules = mock(com.casahost.backend.schedules.service.ScheduleService.class);
        var scenes = mock(com.casahost.backend.scenes.service.SceneService.class);
        var rules = mock(com.casahost.backend.rules.service.RuleService.class);
        var recommendations = mock(com.casahost.backend.recommendations.service.RecommendationService.class);
        var explanation = mock(RecommendationExplanationService.class);
        when(access.getAuthorizedPropertyForOwner(7L, 5L)).thenReturn(Property.builder().id(5L).build());
        when(scenes.get(7L, 99L)).thenReturn(com.casahost.backend.scenes.dto.SceneDetailResponse.builder()
                .id(99L).propertyId(6L).name("Foreign").actions(List.of()).build());
        when(rules.get(7L, 88L)).thenReturn(com.casahost.backend.rules.dto.RuleDetailResponse.builder()
                .id(88L).propertyId(6L).name("Foreign").build());
        AssistantReadOnlyService service = new AssistantReadOnlyService(access, rooms, devices,
                authorization, states, schedules, scenes, rules, recommendations, explanation,
                new com.fasterxml.jackson.databind.ObjectMapper());
        var context = new AssistantToolContextService.ContextRecord(UUID.randomUUID(), 7L, 5L,
                Instant.now().plusSeconds(60), null);

        assertThrows(com.casahost.backend.common.exception.CustomException.class,
                () -> service.sceneDetail(context, 99L));
        assertThrows(com.casahost.backend.common.exception.CustomException.class,
                () -> service.automationDetail(context, 88L));
    }

    @Test
    void sceneDetailPreservesCanonicalOrderAndDisabledActions() {
        OwnerPropertyAccessService access = mock(OwnerPropertyAccessService.class);
        RoomRepository rooms = mock(RoomRepository.class);
        var devices = mock(com.casahost.backend.devices.repository.ControllableDeviceRepository.class);
        DeviceAuthorizationService authorization = mock(DeviceAuthorizationService.class);
        var states = mock(com.casahost.backend.execution.repository.DeviceOperationalStateRepository.class);
        var schedules = mock(com.casahost.backend.schedules.service.ScheduleService.class);
        var scenes = mock(com.casahost.backend.scenes.service.SceneService.class);
        var rules = mock(com.casahost.backend.rules.service.RuleService.class);
        var recommendations = mock(com.casahost.backend.recommendations.service.RecommendationService.class);
        var explanation = mock(RecommendationExplanationService.class);
        when(access.getAuthorizedPropertyForOwner(7L, 5L)).thenReturn(Property.builder().id(5L).build());
        when(scenes.get(7L, 12L)).thenReturn(com.casahost.backend.scenes.dto.SceneDetailResponse.builder()
                .id(12L).propertyId(5L).name("Evening").active(true).actions(List.of(
                        com.casahost.backend.scenes.dto.SceneActionResponse.builder().executionOrder(2)
                                .deviceDisplayName("Light B").capabilityCode(com.casahost.backend.devices.entity.CapabilityCode.TURN_ON)
                                .enabled(false).build(),
                        com.casahost.backend.scenes.dto.SceneActionResponse.builder().executionOrder(1)
                                .deviceDisplayName("Light A").capabilityCode(com.casahost.backend.devices.entity.CapabilityCode.TURN_OFF)
                                .enabled(true).build())).build());
        var service = new AssistantReadOnlyService(access, rooms, devices, authorization, states,
                schedules, scenes, rules, recommendations, explanation, new com.fasterxml.jackson.databind.ObjectMapper());
        var context = new AssistantToolContextService.ContextRecord(UUID.randomUUID(), 7L, 5L,
                Instant.now().plusSeconds(60), null);
        var result = (AssistantToolDtos.SceneDetailView) service.sceneDetail(context, 12L).data();
        assertEquals(2, result.actions().size());
        assertEquals("Light A", result.actions().get(0).device());
        assertEquals("Light B", result.actions().get(1).device());
        assertEquals(false, result.actions().get(1).enabled());
    }

    @Test
    void persistentListsExposeOnlyCanonicalTypedReferencesFromScopedServices() {
        OwnerPropertyAccessService access = mock(OwnerPropertyAccessService.class);
        RoomRepository rooms = mock(RoomRepository.class);
        var devices = mock(com.casahost.backend.devices.repository.ControllableDeviceRepository.class);
        DeviceAuthorizationService authorization = mock(DeviceAuthorizationService.class);
        var states = mock(com.casahost.backend.execution.repository.DeviceOperationalStateRepository.class);
        var schedules = mock(com.casahost.backend.schedules.service.ScheduleService.class);
        var scenes = mock(com.casahost.backend.scenes.service.SceneService.class);
        var rules = mock(com.casahost.backend.rules.service.RuleService.class);
        var recommendations = mock(com.casahost.backend.recommendations.service.RecommendationService.class);
        var explanation = mock(RecommendationExplanationService.class);
        when(access.getAuthorizedPropertyForOwner(7L, 5L)).thenReturn(Property.builder().id(5L).build());
        when(schedules.list(7L, 5L, null)).thenReturn(List.of(
                ScheduleSummaryResponse.builder().id(21L).name("Evening").enabled(true).build()));
        when(scenes.list(7L, 5L, null, null)).thenReturn(List.of(
                com.casahost.backend.scenes.dto.SceneSummaryResponse.builder().id(12L).name("Night").active(true).build()));
        when(rules.list(7L, 5L, null, null, null)).thenReturn(List.of(
                com.casahost.backend.rules.dto.RuleSummaryResponse.builder().id(42L).name("Warm room").enabled(true).build()));
        var service = new AssistantReadOnlyService(access, rooms, devices, authorization, states,
                schedules, scenes, rules, recommendations, explanation, new com.fasterxml.jackson.databind.ObjectMapper());
        var context = new AssistantToolContextService.ContextRecord(UUID.randomUUID(), 7L, 5L,
                Instant.now().plusSeconds(60), null);
        assertEquals("schedule:21", ((AssistantToolDtos.ScheduleView) ((List<?>) service.listSchedules(context).data()).get(0)).reference());
        assertEquals("scene:12", ((AssistantToolDtos.SceneView) ((List<?>) service.listScenes(context).data()).get(0)).reference());
        assertEquals("automation:42", ((AssistantToolDtos.AutomationView) ((List<?>) service.listAutomations(context).data()).get(0)).reference());
    }

    @Test
    void nextScheduleUsesCanonicalFutureInstantAndStableIdTieBreak() {
        OwnerPropertyAccessService access = mock(OwnerPropertyAccessService.class);
        RoomRepository rooms = mock(RoomRepository.class);
        var devices = mock(com.casahost.backend.devices.repository.ControllableDeviceRepository.class);
        DeviceAuthorizationService authorization = mock(DeviceAuthorizationService.class);
        var states = mock(com.casahost.backend.execution.repository.DeviceOperationalStateRepository.class);
        var schedules = mock(com.casahost.backend.schedules.service.ScheduleService.class);
        var scenes = mock(com.casahost.backend.scenes.service.SceneService.class);
        var rules = mock(com.casahost.backend.rules.service.RuleService.class);
        var recommendations = mock(com.casahost.backend.recommendations.service.RecommendationService.class);
        var explanation = mock(RecommendationExplanationService.class);
        when(access.getAuthorizedPropertyForOwner(7L, 5L)).thenReturn(Property.builder().id(5L).build());
        Instant next = Instant.now().plusSeconds(3600);
        when(schedules.list(7L, 5L, true)).thenReturn(List.of(
                ScheduleSummaryResponse.builder().id(9L).name("Later").nextRunAt(next.plusSeconds(60)).build(),
                ScheduleSummaryResponse.builder().id(8L).name("Second tie").nextRunAt(next).build(),
                ScheduleSummaryResponse.builder().id(3L).name("First tie").nextRunAt(next).build(),
                ScheduleSummaryResponse.builder().id(2L).name("Expired").nextRunAt(Instant.now().minusSeconds(60)).build()));
        AssistantReadOnlyService service = new AssistantReadOnlyService(access, rooms, devices,
                authorization, states, schedules, scenes, rules, recommendations, explanation,
                new com.fasterxml.jackson.databind.ObjectMapper());
        var context = new AssistantToolContextService.ContextRecord(UUID.randomUUID(), 7L, 5L,
                Instant.now().plusSeconds(60), null);

        var result = (AssistantToolDtos.UpcomingScheduleView) service.nextSchedule(context).data();
        assertEquals("schedule:3", result.reference());
        assertEquals(next, result.nextRunAt());
        org.mockito.Mockito.verify(schedules).list(7L, 5L, true);
        when(schedules.list(7L, 5L, true)).thenReturn(List.of());
        var empty = (AssistantToolDtos.UpcomingScheduleView) service.nextSchedule(context).data();
        assertEquals("NONE", empty.status());
        assertNull(empty.reference());
    }

    @Test
    void deviceListOrderIsDeterministicForTypedOrdinalReferences() {
        OwnerPropertyAccessService access = mock(OwnerPropertyAccessService.class);
        RoomRepository rooms = mock(RoomRepository.class);
        var devices = mock(com.casahost.backend.devices.repository.ControllableDeviceRepository.class);
        DeviceAuthorizationService authorization = mock(DeviceAuthorizationService.class);
        var states = mock(com.casahost.backend.execution.repository.DeviceOperationalStateRepository.class);
        var schedules = mock(com.casahost.backend.schedules.service.ScheduleService.class);
        var scenes = mock(com.casahost.backend.scenes.service.SceneService.class);
        var rules = mock(com.casahost.backend.rules.service.RuleService.class);
        var recommendations = mock(com.casahost.backend.recommendations.service.RecommendationService.class);
        var explanation = mock(RecommendationExplanationService.class);

        List<ControllableDevice> repositoryOrder = List.of(
                device(44L, "E2E Light B", DeviceType.LIGHT),
                device(42L, "E2E Curtain A", DeviceType.CURTAIN),
                device(43L, "E2E Light A", DeviceType.LIGHT),
                device(41L, "E2E AC A", DeviceType.AIR_CONDITIONER));
        when(authorization.resolveOwnerDevicesBatch(7L)).thenReturn(repositoryOrder.stream()
                .map(item -> OwnerDeviceResponse.builder().id(item.getId()).propertyId(5L).canView(true).build()).toList());
        when(devices.findByPropertyId(5L)).thenReturn(repositoryOrder);
        when(rooms.findByPropertyId(5L)).thenReturn(List.of());
        when(access.getAuthorizedPropertyForOwner(7L, 5L)).thenReturn(null);

        AssistantReadOnlyService service = new AssistantReadOnlyService(access, rooms, devices,
                authorization, states, schedules, scenes, rules, recommendations, explanation,
                new com.fasterxml.jackson.databind.ObjectMapper());
        AssistantToolContextService.ContextRecord context = new AssistantToolContextService.ContextRecord(
                UUID.randomUUID(), 7L, 5L, java.time.Instant.now().plusSeconds(60), null);

        var result = service.listDevices(context, new AssistantToolDtos.ListDevicesInput(null, null, null, 50));
        @SuppressWarnings("unchecked")
        List<DeviceView> ordered = (List<DeviceView>) result.data();

        assertIterableEquals(List.of("E2E AC A", "E2E Curtain A", "E2E Light A", "E2E Light B"),
                ordered.stream().map(DeviceView::reference).toList());
    }

    private static ControllableDevice device(Long id, String name, DeviceType type) {
        return ControllableDevice.builder().id(id).propertyId(5L).displayName(name).deviceType(type).build();
    }

    @Test
    void exactAuthorizedDeviceRoomProvidesMissingRoomForTypedFollowUp() {
        OwnerPropertyAccessService access = mock(OwnerPropertyAccessService.class);
        RoomRepository rooms = mock(RoomRepository.class);
        var devices = mock(com.casahost.backend.devices.repository.ControllableDeviceRepository.class);
        DeviceAuthorizationService authorization = mock(DeviceAuthorizationService.class);
        var states = mock(com.casahost.backend.execution.repository.DeviceOperationalStateRepository.class);
        var schedules = mock(com.casahost.backend.schedules.service.ScheduleService.class);
        var scenes = mock(com.casahost.backend.scenes.service.SceneService.class);
        var rules = mock(com.casahost.backend.rules.service.RuleService.class);
        var recommendations = mock(com.casahost.backend.recommendations.service.RecommendationService.class);
        var explanation = mock(RecommendationExplanationService.class);

        ControllableDevice ac = ControllableDevice.builder().id(41L).propertyId(5L)
                .roomId(12L).displayName("E2E AC A").build();
        Room bedroom = Room.builder().id(12L).propertyId(5L).name("E2E Bedroom").build();
        when(authorization.resolveOwnerDevicesBatch(7L)).thenReturn(List.of(
                OwnerDeviceResponse.builder().id(41L).propertyId(5L).canView(true).build()));
        when(authorization.resolveOwnerPropertyDevices(7L, 5L)).thenReturn(List.of(
                OwnerDeviceResponse.builder().id(41L).propertyId(5L).displayName("E2E AC A")
                        .roomId(12L).roomName("E2E Bedroom").canView(true).build()));
        when(devices.findByPropertyId(5L)).thenReturn(List.of(ac));
        when(rooms.findByIdAndPropertyId(12L, 5L)).thenReturn(Optional.of(bedroom));
        when(access.getAuthorizedPropertyForOwner(7L, 5L)).thenReturn(null);

        AssistantReadOnlyService service = new AssistantReadOnlyService(access, rooms, devices,
                authorization, states, schedules, scenes, rules, recommendations, explanation,
                new com.fasterxml.jackson.databind.ObjectMapper());
        AssistantToolContextService.ContextRecord context = new AssistantToolContextService.ContextRecord(
                UUID.randomUUID(), 7L, 5L, java.time.Instant.now().plusSeconds(60), null);

        assertEquals("E2E Bedroom", service.exactAuthorizedDeviceRoom(context, "E2E AC A"));
        assertNull(service.exactAuthorizedDeviceRoom(context, "unknown"));
    }
}
