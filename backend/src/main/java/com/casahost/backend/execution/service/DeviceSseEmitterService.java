package com.casahost.backend.execution.service;

import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Collections;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

@Slf4j
@Service
public class DeviceSseEmitterService {

    /** Owner-safe projection of the durable command lifecycle. */
    public record DeviceCommandStatusEvent(String requestId, Long deviceId,
                                           String status, String failureCode,
                                           Instant completedAt, String correlationId) { }

    private final DeviceAuthorizationService deviceAuthorizationService;
    private final OwnerPropertyAccessService ownerPropertyAccessService;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final PropertyRepository propertyRepository;
    private final TaskExecutor fanoutExecutor;
    private final Map<String, UserSseSubscriber> subscribers = new ConcurrentHashMap<>();

    /** Compatibility constructor used by focused unit tests.  Synchronous
     * fanout keeps those tests deterministic; the Spring constructor below
     * enables bounded asynchronous writes in the running application. */
    public DeviceSseEmitterService(DeviceAuthorizationService deviceAuthorizationService,
                                    OwnerPropertyAccessService ownerPropertyAccessService) {
        this(deviceAuthorizationService, ownerPropertyAccessService, null, null, null);
    }

    @Autowired
    public DeviceSseEmitterService(DeviceAuthorizationService deviceAuthorizationService,
                                   OwnerPropertyAccessService ownerPropertyAccessService,
                                   @Qualifier("deviceSseFanoutExecutor") TaskExecutor fanoutExecutor,
                                   ControllableDeviceRepository controllableDeviceRepository,
                                   PropertyRepository propertyRepository) {
        this.deviceAuthorizationService = deviceAuthorizationService;
        this.ownerPropertyAccessService = ownerPropertyAccessService;
        this.fanoutExecutor = fanoutExecutor;
        this.controllableDeviceRepository = controllableDeviceRepository;
        this.propertyRepository = propertyRepository;
    }

    private static class UserSseSubscriber {
        final String connectionId;
        final Long userId;
        final SseEmitter emitter;
        final Set<Long> authorizedDeviceIds;
        final Set<Long> authorizedPropertyIds;

        UserSseSubscriber(String connectionId, Long userId, SseEmitter emitter,
                          Set<Long> authorizedDeviceIds, Set<Long> authorizedPropertyIds) {
            this.connectionId = connectionId;
            this.userId = userId;
            this.emitter = emitter;
            this.authorizedDeviceIds = authorizedDeviceIds;
            this.authorizedPropertyIds = authorizedPropertyIds;
        }
    }

    public SseEmitter createEmitter(Long userId) {
        String connectionId = UUID.randomUUID().toString();
        SseEmitter emitter = new SseEmitter(180_000L); // 3-minute SSE stream timeout

        Set<Long> authorizedDeviceIds = resolveAuthorizedDeviceIds(userId);
        Set<Long> authorizedPropertyIds = resolveAuthorizedPropertyIds(userId);
        UserSseSubscriber subscriber = new UserSseSubscriber(
                connectionId,
                userId,
                emitter,
                authorizedDeviceIds,
                authorizedPropertyIds);
        subscribers.put(connectionId, subscriber);

        emitter.onCompletion(() -> subscribers.remove(connectionId));
        emitter.onTimeout(() -> {
            subscribers.remove(connectionId);
            emitter.complete();
        });
        emitter.onError((ex) -> {
            subscribers.remove(connectionId);
            emitter.completeWithError(ex);
        });

        // Send initial connection event
        try {
            emitter.send(SseEmitter.event()
                    .name("CONNECTED")
                    .data("{\"status\":\"CONNECTED\",\"connectionId\":\"" + connectionId + "\"}"));
        } catch (IOException e) {
            subscribers.remove(connectionId);
        }

        return emitter;
    }

    /**
     * Disconnect all streams for a user so a new stream must establish a fresh
     * authorization snapshot after any relevant access change.
     */
    public void invalidateUser(Long userId) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    invalidateUserNow(userId);
                }
            });
            return;
        }
        invalidateUserNow(userId);
    }

    private void invalidateUserNow(Long userId) {
        subscribers.forEach((connectionId, subscriber) -> {
            if (Objects.equals(subscriber.userId, userId) && subscribers.remove(connectionId, subscriber)) {
                subscriber.emitter.complete();
            }
        });
    }

    /**
     * Property-level changes can affect multiple owners.  Closing all streams
     * is deliberately fail-closed; each client reconnects and receives a new
     * snapshot from the authoritative permission service.
     */
    public void invalidateAll() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    invalidateAllNow();
                }
            });
            return;
        }
        invalidateAllNow();
    }

    private void invalidateAllNow() {
        subscribers.forEach((connectionId, subscriber) -> {
            if (subscribers.remove(connectionId, subscriber)) {
                subscriber.emitter.complete();
            }
        });
    }

    public void emitDeviceEvent(Long controllableDeviceId, String eventName, Object eventData) {
        subscribers.forEach((connId, sub) -> {
            if (!sub.authorizedDeviceIds.contains(controllableDeviceId)) {
                return;
            }
            dispatch(() -> sendDeviceEvent(connId, sub, eventName, eventData));
        });
    }

    /**
     * Publishes command status only after its transaction commits. If the
     * caller is outside a transaction, the durable status has already been
     * committed and the event is dispatched immediately.
     */
    public void emitCommandStatusAfterCommit(Long deviceId, String eventName,
                                             DeviceCommandStatusEvent event) {
        Runnable dispatchEvent = () -> emitDeviceEvent(deviceId, eventName, event);
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            dispatchEvent.run();
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                dispatchEvent.run();
            }
        });
    }

    public void emitControllerEvent(Long controllerNodeId, String eventName, Object eventData) {
        subscribers.forEach((connId, sub) -> {
            // Controller availability is owner-visible only when the owner can
            // view at least one device bound to that controller.  The previous
            // broadcast path leaked controller keys/status across owners.
            if (!isControllerAuthorizedForSubscriber(controllerNodeId, sub)) {
                return;
            }
            dispatch(() -> sendEvent(connId, sub, eventName, eventData));
        });
    }

    private boolean isControllerAuthorizedForSubscriber(Long controllerNodeId, UserSseSubscriber subscriber) {
        if (controllerNodeId == null || controllableDeviceRepository == null
                || subscriber.authorizedDeviceIds.isEmpty()) {
            return false;
        }
        return controllableDeviceRepository.findAllById(subscriber.authorizedDeviceIds).stream()
                .filter(Objects::nonNull)
                .map(ControllableDevice::getControllerNodeId)
                .anyMatch(controllerNodeId::equals);
    }

    /**
     * Emits property-scoped orchestration events using the authorization
     * snapshot captured when each Owner stream was established.
     */
    public void emitSceneEvent(Long propertyId, String eventName, Object eventData) {
        subscribers.forEach((connId, sub) -> {
            if (propertyId != null && sub.authorizedPropertyIds.contains(propertyId)) {
                dispatch(() -> sendEvent(connId, sub, eventName, eventData));
            }
        });
    }

    /** Owner-safe assistant event fan-out through the existing SSE channel. */
    public void emitAssistantEvent(Long propertyId, String eventName, Object eventData) {
        String tenantId = resolveTenantId(propertyId);
        subscribers.forEach((connId, sub) -> {
            if (propertyId != null && sub.authorizedPropertyIds.contains(propertyId)) {
                Map<String, Object> envelope = new java.util.LinkedHashMap<>();
                envelope.put("eventId", UUID.randomUUID().toString());
                envelope.put("type", eventName);
                envelope.put("tenantId", tenantId);
                envelope.put("propertyId", propertyId);
                envelope.put("occurredAt", Instant.now().toString());
                envelope.put("payload", eventData == null ? Map.of() : eventData);
                dispatch(() -> sendEvent(connId, sub, eventName, envelope));
            }
        });
    }

    private String resolveTenantId(Long propertyId) {
        if (propertyRepository == null || propertyId == null) return "tenant-casahost-global-01";
        return propertyRepository.findById(propertyId).map(property -> property.getTenantId())
                .filter(value -> value != null && !value.isBlank())
                .orElse("tenant-casahost-global-01");
    }

    private void dispatch(Runnable sendTask) {
        if (fanoutExecutor == null) {
            sendTask.run();
            return;
        }
        try {
            fanoutExecutor.execute(sendTask);
        } catch (RuntimeException rejected) {
            // Realtime is intentionally lossy; REST remains durable truth and
            // a saturated fanout queue must never delay device control.
            log.debug("SSE fanout queue rejected event errorType={}",
                    rejected.getClass().getSimpleName());
        }
    }

    private void sendDeviceEvent(String connectionId, UserSseSubscriber sub,
                                 String eventName, Object eventData) {
        sendEvent(connectionId, sub, eventName, eventData);
    }

    private void sendEvent(String connectionId, UserSseSubscriber sub,
                           String eventName, Object eventData) {
        try {
            sub.emitter.send(SseEmitter.event().name(eventName).data(eventData));
        } catch (Exception e) {
            log.debug("Removing failed SSE subscriber {}", connectionId);
            subscribers.remove(connectionId, sub);
        }
    }

    private Set<Long> resolveAuthorizedDeviceIds(Long userId) {
        return Collections.unmodifiableSet(deviceAuthorizationService.resolveOwnerDevicesBatch(userId).stream()
                .filter(device -> Boolean.TRUE.equals(device.getCanView()))
                .map(device -> device.getId())
                .collect(Collectors.toSet()));
    }

    private Set<Long> resolveAuthorizedPropertyIds(Long userId) {
        return Collections.unmodifiableSet(ownerPropertyAccessService.getAuthorizedPropertiesForOwner(userId).stream()
                .map(property -> property.getId())
                .collect(Collectors.toSet()));
    }
}
