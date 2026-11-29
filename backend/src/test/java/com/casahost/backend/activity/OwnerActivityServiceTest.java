package com.casahost.backend.activity;

import com.casahost.backend.activity.dto.OwnerActivityPageResponse;
import com.casahost.backend.activity.service.OwnerActivityService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.execution.entity.CommandStatus;
import com.casahost.backend.execution.entity.DeviceCommand;
import com.casahost.backend.execution.repository.DeviceCommandRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.rooms.entity.Room;
import com.casahost.backend.rooms.repository.RoomRepository;
import com.casahost.backend.rules.repository.RuleExecutionRepository;
import com.casahost.backend.schedules.repository.ScheduleRunRepository;
import com.casahost.backend.scenes.repository.SceneExecutionActionRepository;
import com.casahost.backend.scenes.repository.SceneExecutionRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class OwnerActivityServiceTest {

    @Mock DeviceCommandRepository deviceCommandRepository;
    @Mock ControllableDeviceRepository controllableDeviceRepository;
    @Mock RoomRepository roomRepository;
    @Mock SceneExecutionRepository sceneExecutionRepository;
    @Mock SceneExecutionActionRepository sceneExecutionActionRepository;
    @Mock RuleExecutionRepository ruleExecutionRepository;
    @Mock ScheduleRunRepository scheduleRunRepository;
    @Mock OwnerPropertyAccessService ownerPropertyAccessService;

    @Test
    void listProjectsOnlyPropertyScopedDirectCommandsWithStableKey() {
        OwnerActivityService service = service();
        Property property = Property.builder().id(7L).name("Villa").build();
        ControllableDevice device = ControllableDevice.builder().id(11L).propertyId(7L)
                .displayName("Living Room Light").roomId(3L).build();
        DeviceCommand command = DeviceCommand.builder().id(42L).controllableDeviceId(11L)
                .requestedByUserId(99L).capabilityCode("TURN_ON").parameters("{}")
                .status(CommandStatus.SUCCESS).requestedAt(Instant.parse("2026-01-01T10:00:00Z"))
                .build();
        when(ownerPropertyAccessService.getAuthorizedPropertyForOwner(99L, 7L)).thenReturn(property);
        when(deviceCommandRepository.findActivityCandidates(eq(7L), any(Instant.class), eq(0), eq(0L), any())).thenReturn(List.of(command));
        when(sceneExecutionRepository.findActivityCandidates(eq(7L), any(Instant.class), eq(0), eq(0L), any())).thenReturn(List.of());
        when(ruleExecutionRepository.findActivityCandidates(eq(7L), any(Instant.class), eq(0), eq(0L), any())).thenReturn(List.of());
        when(scheduleRunRepository.findActivityCandidates(eq(7L), any(Instant.class), eq(0), eq(0L), any())).thenReturn(List.of());
        when(controllableDeviceRepository.findAllById(any())).thenReturn(List.of(device));
        when(roomRepository.findByPropertyId(7L)).thenReturn(List.of(Room.builder().id(3L).propertyId(7L).name("Living Room").build()));
        when(sceneExecutionActionRepository.countBySceneExecutionIdIn(any())).thenReturn(List.of());

        OwnerActivityPageResponse page = service.list(99L, 7L, "ALL", 20, null);

        assertFalse(page.isHasMore());
        assertEquals(1, page.getItems().size());
        assertEquals("device:42", page.getItems().get(0).getActivityKey());
        assertEquals("Living Room Light turned on", page.getItems().get(0).getTitle());
        assertEquals("Villa", page.getItems().get(0).getPropertyName());
        verify(deviceCommandRepository).findActivityCandidates(eq(7L), any(Instant.class), eq(0), eq(0L), any());
    }

    @Test
    void detailUsesPropertyScopedDirectLookupAndDoesNotLeakForeignResource() {
        OwnerActivityService service = service();
        Property property = Property.builder().id(7L).name("Villa").build();
        when(ownerPropertyAccessService.getAuthorizedPropertyForOwner(99L, 7L)).thenReturn(property);
        when(deviceCommandRepository.findDirectActivityById(42L, 7L)).thenReturn(Optional.empty());

        CustomException error = assertThrows(CustomException.class,
                () -> service.get(99L, 7L, "device:42"));

        assertEquals(HttpStatus.NOT_FOUND, error.getStatus());
        assertEquals("ACTIVITY_NOT_FOUND", error.getError());
        verify(deviceCommandRepository).findDirectActivityById(42L, 7L);
        verify(deviceCommandRepository, never()).findById(anyLong());
    }

    private OwnerActivityService service() {
        return new OwnerActivityService(deviceCommandRepository, controllableDeviceRepository, roomRepository,
                sceneExecutionRepository, sceneExecutionActionRepository, ruleExecutionRepository,
                scheduleRunRepository, ownerPropertyAccessService, new ObjectMapper());
    }
}
