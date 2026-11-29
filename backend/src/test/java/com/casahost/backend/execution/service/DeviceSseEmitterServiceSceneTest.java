package com.casahost.backend.execution.service;

import com.casahost.backend.devices.dto.OwnerDeviceResponse;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.util.ReflectionUtils;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionSynchronizationUtils;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DeviceSseEmitterServiceSceneTest {

    @Mock DeviceAuthorizationService deviceAuthorizationService;
    @Mock OwnerPropertyAccessService ownerPropertyAccessService;

    @Test
    void sceneEventsUsePropertySnapshotAndDoNotQueryAuthorizationPerEvent() {
        when(deviceAuthorizationService.resolveOwnerDevicesBatch(11L)).thenReturn(List.of(
                OwnerDeviceResponse.builder().id(41L).canView(true).build()));
        when(ownerPropertyAccessService.getAuthorizedPropertiesForOwner(11L))
                .thenReturn(List.of(Property.builder().id(77L).build()));
        DeviceSseEmitterService service = new DeviceSseEmitterService(
                deviceAuthorizationService, ownerPropertyAccessService);
        SseEmitter emitter = service.createEmitter(11L);
        service.emitSceneEvent(77L, "SCENE_EXECUTION_CHANGED", "payload");
        service.emitSceneEvent(999L, "SCENE_EXECUTION_CHANGED", "payload");

        verify(ownerPropertyAccessService, times(1)).getAuthorizedPropertiesForOwner(11L);
        verify(deviceAuthorizationService, times(1)).resolveOwnerDevicesBatch(11L);
        org.assertj.core.api.Assertions.assertThat(emitter).isNotNull();
    }

    @Test
    void propertyMismatchIsDroppedAndADeadSubscriberDoesNotStopOthers() throws Exception {
        DeviceSseEmitterService service = new DeviceSseEmitterService(
                deviceAuthorizationService, ownerPropertyAccessService);
        SseEmitter authorized = org.mockito.Mockito.mock(SseEmitter.class);
        SseEmitter dead = org.mockito.Mockito.mock(SseEmitter.class);
        doThrow(new IOException("closed")).when(dead).send(any(SseEmitter.SseEventBuilder.class));
        addSubscriber(service, "authorized", authorized, Set.of(77L));
        addSubscriber(service, "dead", dead, Set.of(77L));

        service.emitSceneEvent(999L, "SCENE_EXECUTION_CHANGED", "hidden");
        verify(authorized, times(0)).send(any(SseEmitter.SseEventBuilder.class));

        service.emitSceneEvent(77L, "SCENE_EXECUTION_CHANGED", "visible");
        verify(authorized, times(1)).send(any(SseEmitter.SseEventBuilder.class));
        verify(dead, times(1)).send(any(SseEmitter.SseEventBuilder.class));
    }

    @Test
    void terminalCommandEventIsNotSentUntilTheOwningTransactionCommits() throws Exception {
        DeviceSseEmitterService service = new DeviceSseEmitterService(
                deviceAuthorizationService, ownerPropertyAccessService);
        SseEmitter emitter = org.mockito.Mockito.mock(SseEmitter.class);
        addSubscriber(service, "command", emitter, Set.of(77L));
        TransactionSynchronizationManager.initSynchronization();
        try {
            service.emitCommandStatusAfterCommit(41L, "DEVICE_COMMAND_SUCCESS",
                    new DeviceSseEmitterService.DeviceCommandStatusEvent(
                            "cmd-safe", 41L, "SUCCESS", null, java.time.Instant.now(), null));
            verify(emitter, times(0)).send(any(SseEmitter.SseEventBuilder.class));
            TransactionSynchronizationUtils.triggerAfterCommit();
            verify(emitter, times(1)).send(any(SseEmitter.SseEventBuilder.class));
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @SuppressWarnings("unchecked")
    private static void addSubscriber(DeviceSseEmitterService service, String id,
                                      SseEmitter emitter, Set<Long> propertyIds) throws Exception {
        Field subscribersField = ReflectionUtils.findField(DeviceSseEmitterService.class, "subscribers");
        if (subscribersField == null) throw new IllegalStateException("subscriber map not found");
        ReflectionUtils.makeAccessible(subscribersField);
        Map<String, Object> subscribers = (Map<String, Object>) subscribersField.get(service);

        Class<?> subscriberType = java.util.Arrays.stream(DeviceSseEmitterService.class.getDeclaredClasses())
                .filter(type -> "UserSseSubscriber".equals(type.getSimpleName()))
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("subscriber type not found"));
        Constructor<?> constructor = subscriberType.getDeclaredConstructor(
                String.class, Long.class, SseEmitter.class, Set.class, Set.class);
        ReflectionUtils.makeAccessible(constructor);
        Object subscriber = constructor.newInstance(id, 11L, emitter, Set.of(41L), propertyIds);
        subscribers.put(id, subscriber);
    }
}
