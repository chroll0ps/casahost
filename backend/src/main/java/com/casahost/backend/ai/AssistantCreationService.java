package com.casahost.backend.ai;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.ai.entity.AssistantMutationState;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.rooms.repository.RoomRepository;
import com.casahost.backend.scenes.dto.CreateSceneRequest;
import com.casahost.backend.scenes.dto.SceneActionRequest;
import com.casahost.backend.scenes.dto.SceneDetailResponse;
import com.casahost.backend.scenes.service.SceneService;
import com.casahost.backend.schedules.dto.CreateScheduleRequest;
import com.casahost.backend.schedules.dto.ScheduleDetailResponse;
import com.casahost.backend.schedules.entity.ScheduleRecurrenceType;
import com.casahost.backend.schedules.service.ScheduleService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DayOfWeek;
import java.time.Instant;
import java.util.*;

/**
 * R15.6 proposal/confirmation boundary.  Validated proposals and terminal
 * results are durable; persistence is delegated to the canonical SceneService
 * and ScheduleService only after context, expiry, authorization and
 * confirmation are rechecked under a database row lock.
 */
@Service
public class AssistantCreationService {
    private final AssistantToolContextService contexts;
    private final OwnerPropertyAccessService access;
    private final ControllableDeviceRepository devices;
    private final RoomRepository rooms;
    private final SceneService scenes;
    private final ScheduleService schedules;
    private final ObjectMapper mapper;
    private final AssistantCreationMetrics metrics;
    private final AssistantRuntimeStateService runtime;

    public AssistantCreationService(AssistantToolContextService contexts, OwnerPropertyAccessService access,
                                    ControllableDeviceRepository devices, RoomRepository rooms, SceneService scenes,
                                    ScheduleService schedules, ObjectMapper mapper,
                                    AssistantCreationMetrics metrics,
                                    AssistantRuntimeStateService runtime) {
        this.contexts = contexts; this.access = access; this.devices = devices; this.rooms = rooms; this.scenes = scenes;
        this.schedules = schedules; this.mapper = mapper; this.metrics = metrics; this.runtime = runtime;
    }

    public AssistantCreationDtos.ProposalEnvelope proposeSchedule(UUID contextId, AssistantCreationDtos.ScheduleProposalInput input) {
        var context = contexts.require(contextId); requireInput(input);
        var property = access.getAuthorizedPropertyForOwner(context.ownerId(), context.propertyId());
        if (input.temporal() == null || property.getTimezone() == null || !property.getTimezone().equals(input.temporal().timezone())) {
            throw invalid("Schedule timezone must match the property timezone", "PROPERTY_TIMEZONE_MISMATCH");
        }
        if (input.expiresAt() != null && input.expiresAt().isBefore(Instant.now())) return envelope("EXPIRED", null, "Schedule proposal expired");
        // A textual device reference is accepted only as a resolver hint.  It
        // is resolved within the authorized property and never used as auth.
        if (resolveDevice(context.propertyId(), input.deviceId(), input.deviceReference(), input.roomReference()).size() != 1) {
            metrics.clarification("schedule");
            return envelope("AMBIGUOUS", null, "Schedule target is ambiguous or unavailable");
        }
        UUID proposalId = input.proposalId() == null ? UUID.randomUUID() : input.proposalId();
        var existingState = runtime.scoped(proposalId, context.ownerId(), context.propertyId(), context.contextId()).orElse(null);
        if (existingState != null) return envelope(existingState.getStatus(), runtime.readPayload(existingState, AssistantCreationDtos.ScheduleProposalInput.class), null);
        Instant expiresAt = input.expiresAt() == null ? Instant.now().plusSeconds(120) : input.expiresAt();
        if (input.expiresAt() == null) input = new AssistantCreationDtos.ScheduleProposalInput(input.proposalId(), input.conversationId(), input.displayName(), input.sceneId(), input.sceneReference(), input.deviceId(), input.roomReference(), input.deviceReference(), input.capability(), input.normalizedAction(), input.normalizedValue(), input.temporal(), input.enabledOnCreate(), expiresAt, input.proposalVersion(), input.correlationId(), input.propertyContextReference(), input.confirmationState(), input.status());
        runtime.put("SCHEDULE", proposalId, context.ownerId(), context.propertyId(), context.contextId(), input.conversationId(), "PROPOSED",
                expiresAt, "schedule:" + proposalId, input);
        metrics.proposal("schedule", "PROPOSED");
        return envelope("PROPOSED", input, null);
    }

    public AssistantCreationDtos.ProposalEnvelope proposeScene(UUID contextId, AssistantCreationDtos.SceneProposalInput input) {
        var context = contexts.require(contextId); requireSceneInput(input);
        access.getAuthorizedPropertyForOwner(context.ownerId(), context.propertyId());
        if (input.expiresAt() != null && input.expiresAt().isBefore(Instant.now())) return envelope("EXPIRED", null, "Scene proposal expired");
        for (var action : input.actions()) {
            if (resolveDevice(context.propertyId(), null, action.deviceReference(), action.roomReference()).size() != 1) {
                metrics.clarification("scene"); return envelope("AMBIGUOUS", null, "A scene action target is ambiguous or unavailable");
            }
        }
        UUID proposalId = input.proposalId() == null ? UUID.randomUUID() : input.proposalId();
        var existingState = runtime.scoped(proposalId, context.ownerId(), context.propertyId(), context.contextId()).orElse(null);
        if (existingState != null) return envelope(existingState.getStatus(), runtime.readPayload(existingState, AssistantCreationDtos.SceneProposalInput.class), null);
        Instant expiresAt = input.expiresAt() == null ? Instant.now().plusSeconds(120) : input.expiresAt();
        if (input.expiresAt() == null) input = new AssistantCreationDtos.SceneProposalInput(input.proposalId(), input.conversationId(), input.displayName(), input.actions(), expiresAt, input.proposalVersion(), input.correlationId(), input.propertyContextReference(), input.confirmationState(), input.status());
        runtime.put("SCENE", proposalId, context.ownerId(), context.propertyId(), context.contextId(), input.conversationId(), "PROPOSED",
                expiresAt, "scene:" + proposalId, input);
        metrics.proposal("scene", "PROPOSED");
        return envelope("PROPOSED", input, null);
    }

    @Transactional
    public AssistantCreationDtos.ScheduleCreationResult confirmSchedule(UUID contextId, UUID proposalId) {
        var context = contexts.require(contextId); AssistantMutationState state = runtime.requireForUpdate(proposalId, context.ownerId(), context.propertyId(), contextId);
        AssistantCreationDtos.ScheduleProposalInput input = runtime.readPayload(state, AssistantCreationDtos.ScheduleProposalInput.class);
            AssistantCreationDtos.ScheduleCreationResult replay = runtime.readResult(state, AssistantCreationDtos.ScheduleCreationResult.class);
            if (replay != null) { metrics.replay("schedule"); return replay; }
            if (state.getExpiresAt().isBefore(Instant.now())) { var expired = scheduleResult(proposalId, "EXPIRED", input.displayName(), null); runtime.update(state, "EXPIRED", expired); return expired; }
            if (!"PROPOSED".equals(state.getStatus())) return scheduleResult(proposalId, state.getStatus(), input.displayName(), null);
            ScheduleValidation validation = validateSchedule(context, input);
            var property = validation.property();
            ControllableDevice target = validation.target();
            if (validation.duplicate()) return scheduleResult(proposalId, "CONFLICT", input.displayName(), null);
            Long sceneId = input.sceneId();
            // M6 schedules are scene-backed.  When no existing scene was
            // selected, create a canonical one-action scene first through
            // SceneService; no direct repository persistence is used here.
            if (sceneId == null) {
                var existingActionScene = scenes.list(context.ownerId(), context.propertyId(), input.displayName() + " action", true).stream().findFirst().orElse(null);
                if (existingActionScene != null) sceneId = existingActionScene.getId();
            }
            if (sceneId == null) {
                JsonNode sceneParameters = input.normalizedValue() == null
                        ? mapper.createObjectNode()
                        : mapper.valueToTree(input.normalizedValue());
                SceneActionRequest action = new SceneActionRequest(target.getId(), input.normalizedAction() == null ? input.capability() : input.normalizedAction(), sceneParameters, 1, true);
                SceneDetailResponse createdScene = scenes.create(context.ownerId(), new CreateSceneRequest(context.propertyId(), input.displayName() + " action", null, null, true, List.of(action)));
                sceneId = createdScene.getId();
            }
            ScheduleRecurrenceType recurrence = parseRecurrence(input.temporal().recurrenceType());
            List<DayOfWeek> days = input.temporal().daysOfWeek() == null ? List.of() : input.temporal().daysOfWeek().stream().map(this::day).filter(Objects::nonNull).toList();
            CreateScheduleRequest request = new CreateScheduleRequest(context.propertyId(), sceneId, input.displayName(), null, null,
                    input.enabledOnCreate() == null || input.enabledOnCreate(), input.temporal().timezone(), recurrence,
                    input.temporal().localTime(), input.temporal().startDate(), input.temporal().endDate(), days);
            ScheduleDetailResponse created = schedules.create(context.ownerId(), request);
            var result = new AssistantCreationDtos.ScheduleCreationResult(proposalId, "schedule:" + created.getId(), created.getName(), "CREATED",
                    "canonical ScheduleService", created.getLocalTime() == null ? null : created.getLocalTime().toString(), created.getTimezone(), created.getRecurrenceType().name(), Instant.now(), input.correlationId());
            runtime.update(state, "COMPLETED", result); metrics.created("schedule", "CREATED"); return result;
    }

    /** Read-only full revalidation used by mixed plans before their first step. */
    @Transactional
    public void revalidateScheduleForMixedPlan(UUID contextId, UUID proposalId) {
        var context = contexts.require(contextId);
        AssistantMutationState state = runtime.requireForUpdate(proposalId, context.ownerId(), context.propertyId(), contextId);
        if (!"PROPOSED".equals(state.getStatus()) || state.getExpiresAt().isBefore(Instant.now())
                || state.getResultJson() != null) {
            throw invalid("Mixed schedule step is no longer pending", "MIXED_SCHEDULE_STEP_NOT_PENDING");
        }
        AssistantCreationDtos.ScheduleProposalInput input = runtime.readPayload(state, AssistantCreationDtos.ScheduleProposalInput.class);
        ScheduleValidation validation = validateSchedule(context, input);
        if (validation.duplicate()) throw invalid("A matching schedule already exists", "MIXED_SCHEDULE_STEP_CONFLICT");
    }

    public Map<String, String> cancelSchedule(UUID contextId, UUID proposalId) {
        var context = contexts.require(contextId);
        var state = runtime.requireForUpdate(proposalId, context.ownerId(), context.propertyId(), contextId);
        if (state.getResultJson() != null || "COMPLETED".equals(state.getStatus())) return Map.of("status", "ALREADY_EXECUTED");
        if ("CANCELLED".equals(state.getStatus())) return Map.of("status", "CANCELLED");
        runtime.update(state, "CANCELLED", null);
        return Map.of("status", "CANCELLED");
    }

    @Transactional
    public AssistantCreationDtos.SceneCreationResult confirmScene(UUID contextId, UUID proposalId) {
        var context = contexts.require(contextId); AssistantMutationState state = runtime.requireForUpdate(proposalId, context.ownerId(), context.propertyId(), contextId);
        AssistantCreationDtos.SceneProposalInput input = runtime.readPayload(state, AssistantCreationDtos.SceneProposalInput.class);
            AssistantCreationDtos.SceneCreationResult replay = runtime.readResult(state, AssistantCreationDtos.SceneCreationResult.class);
            if (replay != null) { metrics.replay("scene"); return replay; }
            if (state.getExpiresAt().isBefore(Instant.now())) { var expired = sceneResult(proposalId, "EXPIRED", input.displayName(), input.actions().size()); runtime.update(state, "EXPIRED", expired); return expired; }
            access.getAuthorizedPropertyForOwner(context.ownerId(), context.propertyId());
            boolean duplicate = scenes.list(context.ownerId(), context.propertyId(), input.displayName(), true).stream()
                    .anyMatch(existing -> existing.getName().equalsIgnoreCase(input.displayName()));
            if (duplicate) return sceneResult(proposalId, "CONFLICT", input.displayName(), input.actions().size());
            List<SceneActionRequest> actions = new ArrayList<>();
            for (var item : input.actions()) {
                var targets = resolveDevice(context.propertyId(), null, item.deviceReference(), item.roomReference());
                if (targets.size() != 1) throw invalid("Scene action target is no longer available", "ASSISTANT_SCENE_TARGET_INVALID");
                ControllableDevice target = targets.get(0);
                actions.add(new SceneActionRequest(target.getId(), item.normalizedAction() == null ? item.capability() : item.normalizedAction(), item.normalizedValue() == null ? null : mapper.valueToTree(item.normalizedValue()), item.executionOrder(), true));
            }
            SceneDetailResponse created = scenes.create(context.ownerId(), new CreateSceneRequest(context.propertyId(), input.displayName(), null, null, true, actions));
            var result = new AssistantCreationDtos.SceneCreationResult(proposalId, "scene:" + created.getId(), created.getName(), "CREATED", "canonical SceneService", actions.size(), Instant.now(), input.correlationId());
            runtime.update(state, "COMPLETED", result); metrics.created("scene", "CREATED"); return result;
    }

    public Map<String, String> cancelScene(UUID contextId, UUID proposalId) { var context = contexts.require(contextId); var state = runtime.requireForUpdate(proposalId, context.ownerId(), context.propertyId(), contextId); runtime.update(state, "CANCELLED", null); return Map.of("status", "CANCELLED"); }

    private List<ControllableDevice> resolveDevice(Long propertyId, Long deviceId, String reference, String room) {
        List<ControllableDevice> values = devices.findByPropertyId(propertyId).stream().filter(d -> d.getConfigurationStatus() != null && d.getConfigurationStatus().name().equals("ACTIVE")).toList();
        if (deviceId != null) values = values.stream().filter(d -> Objects.equals(d.getId(), deviceId)).toList();
        String ref = normalize(reference), roomRef = normalize(room);
        return values.stream().filter(d -> (ref.isBlank() || normalize(d.getDisplayName()).contains(ref) || deviceType(d).contains(ref) || (ref.equals("daw") && deviceType(d).contains("light")) || (ref.equals("clim") && deviceType(d).contains("air")) || (ref.equals("rideau") && deviceType(d).contains("curtain"))) && (roomRef.isBlank() || roomMatches(d, roomRef))).toList();
    }

    private ScheduleValidation validateSchedule(AssistantToolContextService.ContextRecord context,
                                                AssistantCreationDtos.ScheduleProposalInput input) {
        requireInput(input);
        var property = access.getAuthorizedPropertyForOwner(context.ownerId(), context.propertyId());
        if (property.getTimezone() == null || !property.getTimezone().equals(input.temporal().timezone())) {
            throw invalid("Schedule timezone must match the property timezone", "PROPERTY_TIMEZONE_MISMATCH");
        }
        if (input.expiresAt() != null && input.expiresAt().isBefore(Instant.now())) {
            throw invalid("Schedule proposal expired", "ASSISTANT_SCHEDULE_EXPIRED");
        }
        var targets = resolveDevice(context.propertyId(), input.deviceId(), input.deviceReference(), input.roomReference());
        if (targets.size() != 1) throw invalid("Schedule target is no longer available", "ASSISTANT_SCHEDULE_TARGET_INVALID");
        var recurrence = parseRecurrence(input.temporal().recurrenceType());
        boolean duplicate = schedules.list(context.ownerId(), context.propertyId(), true).stream()
                .anyMatch(existing -> Objects.equals(existing.getName(), input.displayName())
                        && Objects.equals(existing.getLocalTime(), input.temporal().localTime())
                        && existing.getRecurrenceType() == recurrence
                        && Objects.equals(existing.getTimezone(), input.temporal().timezone()));
        return new ScheduleValidation(property, targets.get(0), duplicate);
    }

    private record ScheduleValidation(com.casahost.backend.properties.entity.Property property,
                                      ControllableDevice target, boolean duplicate) { }
    private boolean roomMatches(ControllableDevice d, String room) {
        if (d.getRoomId() == null || room == null || room.isBlank()) return false;
        return rooms.findByIdAndPropertyId(d.getRoomId(), d.getPropertyId())
                .map(value -> {
                    String actual = normalize(value.getName());
                    return actual.contains(room) || room.contains(actual)
                            || (room.equals("salon") && (actual.contains("living") || actual.contains("salon")))
                            || ((room.equals("bedroom") || room.equals("chambrede") || room.equals("بيتالن") || room.equals("بيتالنعاس")) && (actual.contains("bed") || actual.contains("chambre")));
                })
                .orElse(false);
    }
    private String deviceType(ControllableDevice d) { return d.getDeviceType() == null ? "" : d.getDeviceType().name().toLowerCase(Locale.ROOT); }
    private String normalize(String value) { return value == null ? "" : value.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9\\u0600-\\u06ff]", ""); }
    private ScheduleRecurrenceType parseRecurrence(String value) { try { return ScheduleRecurrenceType.valueOf(value.toUpperCase(Locale.ROOT)); } catch (Exception e) { throw invalid("Unsupported recurrence", "INVALID_SCHEDULE_RECURRENCE"); } }
    private DayOfWeek day(String value) { try { return DayOfWeek.valueOf(value.toUpperCase(Locale.ROOT)); } catch (Exception e) { return null; } }
    private void requireInput(AssistantCreationDtos.ScheduleProposalInput input) { if (input == null || input.temporal() == null || input.displayName() == null || input.displayName().isBlank()) throw invalid("Invalid schedule proposal", "INVALID_ASSISTANT_PROPOSAL"); }
    private void requireSceneInput(AssistantCreationDtos.SceneProposalInput input) { if (input == null || input.displayName() == null || input.displayName().isBlank() || input.actions() == null || input.actions().isEmpty()) throw invalid("Invalid scene proposal", "INVALID_ASSISTANT_PROPOSAL"); }
    private CustomException invalid(String message, String code) { return new CustomException(message, HttpStatus.UNPROCESSABLE_ENTITY, code); }
    private AssistantCreationDtos.ProposalEnvelope envelope(String outcome, Object proposal, String message) { return new AssistantCreationDtos.ProposalEnvelope(CREATION_API_VERSION, outcome, proposal, List.of(), message); }
    private AssistantCreationDtos.ScheduleCreationResult scheduleResult(UUID id, String status, String name, String ref) { return new AssistantCreationDtos.ScheduleCreationResult(id, ref, name, status, null, null, null, null, Instant.now(), null); }
    private AssistantCreationDtos.SceneCreationResult sceneResult(UUID id, String status, String name, int count) { return new AssistantCreationDtos.SceneCreationResult(id, null, name, status, null, count, Instant.now(), null); }
    private static final String CREATION_API_VERSION = "r15.6";
}
