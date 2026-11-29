package com.casahost.backend.ai;

import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

/** Bounded safe audit sink; it intentionally stores no prompt, token or secret. */
@Component
public class AssistantDeviceActionAuditService {
    private final CopyOnWriteArrayList<Entry> entries = new CopyOnWriteArrayList<>();
    public void record(UUID proposalId, Long ownerId, Long propertyId, String device, String action, String state, String outcome, String correlationId) {
        if (entries.size() >= 10_000) entries.remove(0);
        entries.add(new Entry(proposalId, ownerId, propertyId, safe(device), safe(action), safe(state), safe(outcome), safe(correlationId), Instant.now()));
    }
    public List<Entry> entries() { return List.copyOf(entries); }
    private String safe(String value) { return value == null ? null : value.substring(0, Math.min(value.length(), 160)); }
    public record Entry(UUID proposalId, Long ownerId, Long propertyId, String deviceReference, String action, String confirmationState, String outcome, String correlationId, Instant occurredAt) { }
}
