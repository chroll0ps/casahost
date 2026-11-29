package com.casahost.backend.e2e;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * TEST_ONLY command sink used by the official isolated acceptance runtime.
 * It is reached from DeviceExecutionService, after Spring authorization and
 * capability checks, and never publishes MQTT or creates a production device
 * command.  The profile and validator make this bean unavailable to normal
 * application startup.
 */
@Component
@Profile("e2e")
public class E2eDeviceCommandSimulator {
    private final Map<String, Map<String, Object>> commands = new ConcurrentHashMap<>();
    private final E2eAssistantMutationGuard mutationGuard;
    private final ControllableDeviceRepository devices;

    @Value("${casahost.e2e.device-simulator.enabled:false}")
    private boolean enabled;

    public E2eDeviceCommandSimulator(E2eAssistantMutationGuard mutationGuard,
                                     ControllableDeviceRepository devices) {
        this.mutationGuard = mutationGuard;
        this.devices = devices;
    }

    public synchronized Map<String, Object> execute(Long userId, Long deviceId, String capability, String parameters, String requestId) {
        if (!enabled) throw new IllegalStateException("E2E_DEVICE_SIMULATOR_DISABLED");
        Map<String, Object> existing = commands.get(requestId);
        if (existing != null) return existing;
        var device = devices.findById(deviceId)
                .orElseThrow(() -> new IllegalStateException("E2E_MUTATION_DEVICE_NOT_FOUND"));
        mutationGuard.authorizeCanonicalExecution(deviceId, device.getPropertyId(),
                device.getDeviceType() == null ? "UNKNOWN" : device.getDeviceType().name(), capability, parameters);
        Map<String, Object> command = Map.of(
                "commandId", "e2e-command-" + requestId.substring(Math.max(0, requestId.length() - 12)),
                "requestId", requestId,
                "status", "SUCCESS",
                "deviceId", deviceId,
                "capability", capability,
                "parameters", parameters == null ? "{}" : parameters,
                "origin", "ASSISTANT",
                "simulated", true,
                "createdAt", Instant.now().toString());
        commands.put(requestId, command);
        return command;
    }

    public int count() { return commands.size(); }

    public List<Map<String, Object>> snapshot() { return new ArrayList<>(commands.values()); }

    public synchronized void reset() { commands.clear(); }
}
