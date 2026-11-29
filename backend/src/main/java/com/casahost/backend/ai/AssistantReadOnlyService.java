package com.casahost.backend.ai;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.devices.entity.ControllableDevice;
import com.casahost.backend.devices.repository.ControllableDeviceRepository;
import com.casahost.backend.permissions.service.DeviceAuthorizationService;
import com.casahost.backend.execution.entity.DeviceOperationalState;
import com.casahost.backend.execution.repository.DeviceOperationalStateRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.recommendations.dto.RecommendationResponse;
import com.casahost.backend.recommendations.service.RecommendationService;
import com.casahost.backend.rules.service.RuleService;
import com.casahost.backend.rooms.entity.Room;
import com.casahost.backend.rooms.repository.RoomRepository;
import com.casahost.backend.scenes.dto.SceneSummaryResponse;
import com.casahost.backend.scenes.service.SceneService;
import com.casahost.backend.schedules.dto.ScheduleSummaryResponse;
import com.casahost.backend.schedules.service.ScheduleService;
import com.casahost.backend.devices.entity.DeviceCapability;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.text.Normalizer;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

/** Canonical read-only domain adapter behind the AI gateway. */
@Service
@Transactional(readOnly = true)
public class AssistantReadOnlyService {
    private final OwnerPropertyAccessService access;
    private final RoomRepository rooms;
    private final ControllableDeviceRepository devices;
    private final DeviceAuthorizationService deviceAuthorization;
    private final DeviceOperationalStateRepository states;
    private final ScheduleService schedules;
    private final SceneService scenes;
    private final RuleService rules;
    private final RecommendationService recommendations;
    private final RecommendationExplanationService explanationService;
    private final ObjectMapper mapper;

    public AssistantReadOnlyService(OwnerPropertyAccessService access,
                                    RoomRepository rooms,
                                    ControllableDeviceRepository devices,
                                    DeviceAuthorizationService deviceAuthorization,
                                    DeviceOperationalStateRepository states,
                                    ScheduleService schedules,
                                    SceneService scenes,
                                    RuleService rules,
                                    RecommendationService recommendations,
                                    RecommendationExplanationService explanationService,
                                    ObjectMapper mapper) {
        this.access = access; this.rooms = rooms; this.devices = devices; this.deviceAuthorization = deviceAuthorization; this.states = states;
        this.schedules = schedules; this.scenes = scenes; this.rules = rules; this.recommendations = recommendations; this.explanationService = explanationService; this.mapper = mapper;
    }

    public AssistantToolDtos.ToolEnvelope propertySummary(AssistantToolContextService.ContextRecord context) {
        Property property = authorized(context);
        int deviceCount = authorizedDeviceIds(context).size();
        return success("get_property_summary", new AssistantToolDtos.PropertySummary(property.getName(), property.getTimezone(),
                rooms.findByPropertyId(property.getId()).size(), deviceCount));
    }

    public AssistantToolDtos.ToolEnvelope listRooms(AssistantToolContextService.ContextRecord context) {
        authorized(context);
        List<AssistantToolDtos.RoomView> result = rooms.findByPropertyId(context.propertyId()).stream()
                .map(room -> new AssistantToolDtos.RoomView(room.getName(), room.getName(), room.getType() == null ? "UNKNOWN" : room.getType().name()))
                .toList();
        return success("list_rooms", result);
    }

    public AssistantToolDtos.ToolEnvelope listDevices(AssistantToolContextService.ContextRecord context,
                                                       AssistantToolDtos.ListDevicesInput input) {
        authorized(context);
        String roomReference = input == null ? null : input.roomReference();
        String deviceType = input == null ? null : input.deviceType();
        String capability = input == null ? null : input.capability();
        Set<Long> authorizedDeviceIds = authorizedDeviceIds(context);
        List<Room> scopedRooms = rooms.findByPropertyId(context.propertyId());
        if (roomReference != null && !roomReference.isBlank()) {
            Resolution<Room> room = resolveRoom(scopedRooms, roomReference);
            if (!room.isSingle()) return roomEnvelope("list_devices", room);
            scopedRooms = List.of(room.value());
        }
        final Set<Long> roomIds = scopedRooms.stream().map(Room::getId).collect(Collectors.toSet());
        List<ControllableDevice> values = devices.findByPropertyId(context.propertyId()).stream()
                .filter(d -> authorizedDeviceIds.contains(d.getId()))
                .filter(d -> roomReference == null || roomIds.contains(d.getRoomId()))
                .filter(d -> deviceType == null || deviceType.isBlank() || matchesDeviceType(d, deviceType))
                .filter(d -> capability == null || capability.isBlank() || d.getCapabilities().stream().anyMatch(c -> normalize(c.getCapabilityCode().name()).contains(normalize(capability))))
                // The order is part of the short-lived typed result-set
                // contract used by ordinal follow-ups.  Repository iteration
                // order is not guaranteed, so make the Owner-visible list and
                // persisted references deterministic before applying limit.
                .sorted(Comparator.comparing(ControllableDevice::getDisplayName,
                                Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER))
                        .thenComparing(ControllableDevice::getId,
                                Comparator.nullsLast(Comparator.naturalOrder())))
                .limit(input == null || input.limit() == null ? 100 : Math.max(1, Math.min(100, input.limit())))
                .toList();
        List<AssistantToolDtos.DeviceView> result = values.stream().map(this::deviceView).toList();
        return success("list_devices", result);
    }

    public AssistantToolDtos.ToolEnvelope deviceState(AssistantToolContextService.ContextRecord context,
                                                       AssistantToolDtos.DeviceStateInput input) {
        authorized(context);
        Set<Long> authorizedDeviceIds = authorizedDeviceIds(context);
        List<ControllableDevice> scoped = devices.findByPropertyId(context.propertyId()).stream()
                .filter(d -> authorizedDeviceIds.contains(d.getId())).toList();
        if (input != null && input.roomReference() != null && !input.roomReference().isBlank()) {
            Resolution<Room> room = resolveRoom(rooms.findByPropertyId(context.propertyId()), input.roomReference());
            if (!room.isSingle()) return roomEnvelope("get_device_state", room);
            scoped = scoped.stream().filter(d -> Objects.equals(d.getRoomId(), room.value().getId())).toList();
        }
        String reference = input == null ? null : input.deviceReference();
        if (reference == null || reference.isBlank()) {
            return new AssistantToolDtos.ToolEnvelope(AssistantToolRegistry.API_VERSION, "get_device_state", "AMBIGUOUS", null,
                    scoped.stream().map(ControllableDevice::getDisplayName).limit(10).toList(), "A device reference is required");
        }
        List<ControllableDevice> matches = scoped.stream().filter(d -> matchesDevice(d, reference)).toList();
        if (matches.size() != 1) {
            return new AssistantToolDtos.ToolEnvelope(AssistantToolRegistry.API_VERSION, "get_device_state",
                    matches.isEmpty() ? "NOT_FOUND" : "AMBIGUOUS", null,
                    matches.stream().map(ControllableDevice::getDisplayName).limit(10).toList(),
                    matches.isEmpty() ? "Device not found" : "More than one device matches");
        }
        ControllableDevice device = matches.get(0);
        DeviceOperationalState state = states.findByControllableDeviceId(device.getId()).orElse(null);
        AssistantToolDtos.DeviceStateView view = stateView(device, state);
        return success("get_device_state", view);
    }

    /**
     * Resolve the room for an already-resolved, owner-scoped device reference.
     * This is deliberately exact-name-only: contextual references must never
     * fall back to arbitrary fuzzy selection after Spring has accepted the
     * typed binding.
     */
    public String exactAuthorizedDeviceRoom(AssistantToolContextService.ContextRecord context,
                                            String deviceReference) {
        authorized(context);
        if (deviceReference == null || deviceReference.isBlank()) return null;
        // Reuse the same property-scoped, owner-authorized projection that
        // the mutation boundary uses.  Existing E2E rows can have a missing
        // or stale ControllableDevice.room_id while the authorization
        // projection still carries the canonical room binding; consulting
        // that projection avoids persisting a provider alias (for example,
        // "the bedroom") as conversational state.
        List<com.casahost.backend.devices.dto.OwnerDeviceResponse> matches =
                deviceAuthorization.resolveOwnerPropertyDevices(context.ownerId(), context.propertyId()).stream()
                        .filter(item -> Boolean.TRUE.equals(item.getCanView()))
                        .filter(item -> normalize(item.getDisplayName()).equals(normalize(deviceReference)))
                        .toList();
        if (matches.size() != 1) return null;
        String roomName = matches.get(0).getRoomName();
        if (roomName != null && !roomName.isBlank()) return roomName;
        Long roomId = matches.get(0).getRoomId();
        if (roomId == null) return null;
        return rooms.findByIdAndPropertyId(roomId, context.propertyId()).map(Room::getName).orElse(null);
    }

    public AssistantToolDtos.ToolEnvelope listSchedules(AssistantToolContextService.ContextRecord context) {
        Property property = authorized(context);
        List<AssistantToolDtos.ScheduleView> result = schedules.list(context.ownerId(), property.getId(), null).stream().map(this::scheduleView).toList();
        return success("list_schedules", result);
    }

    public AssistantToolDtos.ToolEnvelope nextSchedule(AssistantToolContextService.ContextRecord context) {
        Property property = authorized(context);
        return success("get_next_schedule", schedules.list(context.ownerId(), property.getId(), true).stream()
                .filter(item -> item.getNextRunAt() != null && item.getNextRunAt().isAfter(Instant.now()))
                .sorted(Comparator.comparing(ScheduleSummaryResponse::getNextRunAt)
                        .thenComparing(ScheduleSummaryResponse::getId))
                .findFirst()
                .map(item -> new AssistantToolDtos.UpcomingScheduleView("FOUND", "schedule:" + item.getId(),
                        item.getName(), item.getTimezone(), item.getRecurrenceType() == null ? null : item.getRecurrenceType().name(),
                        item.getLocalTime() == null ? null : item.getLocalTime().toString(), item.getNextRunAt()))
                .orElse(new AssistantToolDtos.UpcomingScheduleView("NONE", null, null, property.getTimezone(), null, null, null)));
    }

    public AssistantToolDtos.ToolEnvelope listScenes(AssistantToolContextService.ContextRecord context) {
        Property property = authorized(context);
        List<AssistantToolDtos.SceneView> result = scenes.list(context.ownerId(), property.getId(), null, null).stream().map(this::sceneView).toList();
        return success("list_scenes", result);
    }

    public AssistantToolDtos.ToolEnvelope sceneDetail(AssistantToolContextService.ContextRecord context, Long sceneId) {
        Property property = authorized(context);
        var scene = scenes.get(context.ownerId(), sceneId);
        if (!Objects.equals(scene.getPropertyId(), property.getId())) throw new CustomException("Scene not found", HttpStatus.NOT_FOUND, "SCENE_NOT_FOUND");
        List<com.casahost.backend.scenes.dto.SceneActionResponse> actions = scene.getActions() == null ? List.of() : scene.getActions();
        return success("get_scene_detail", new AssistantToolDtos.SceneDetailView("scene:" + scene.getId(),
                scene.getName(), scene.getDescription(), scene.isActive(), actions.stream()
                .sorted(Comparator.comparing(action -> action.getExecutionOrder() == null ? Integer.MAX_VALUE : action.getExecutionOrder()))
                .map(action -> new AssistantToolDtos.SceneActionView(action.getExecutionOrder() == null ? 0 : action.getExecutionOrder(),
                        action.getDeviceDisplayName(), action.getRoomId() == null ? null
                                : rooms.findByIdAndPropertyId(action.getRoomId(), property.getId()).map(Room::getName).orElse(null),
                        action.getCapabilityCode() == null ? null : action.getCapabilityCode().name(), action.getParameters(), action.isEnabled()))
                .toList()));
    }

    public AssistantToolDtos.ToolEnvelope listAutomations(AssistantToolContextService.ContextRecord context) {
        Property property = authorized(context);
        return success("list_automations", rules.list(context.ownerId(), property.getId(), null, null, null).stream()
                .sorted(Comparator.comparing(item -> item.getId()))
                .map(item -> new AssistantToolDtos.AutomationView("automation:" + item.getId(), item.getName(), item.isEnabled(),
                        item.getTriggerType() == null ? null : item.getTriggerType().name(), item.getSourceDeviceName(), item.getSceneName()))
                .toList());
    }

    public AssistantToolDtos.ToolEnvelope automationDetail(AssistantToolContextService.ContextRecord context, Long ruleId) {
        Property property = authorized(context);
        var rule = rules.get(context.ownerId(), ruleId);
        if (!Objects.equals(rule.getPropertyId(), property.getId())) throw new CustomException("Automation not found", HttpStatus.NOT_FOUND, "AUTOMATION_NOT_FOUND");
        return success("get_automation_detail", new AssistantToolDtos.AutomationDetailView("automation:" + rule.getId(),
                rule.getName(), rule.getDescription(), rule.isEnabled(),
                rule.getTriggerType() == null ? null : rule.getTriggerType().name(), rule.getSourceField(),
                rule.getComparisonOperator() == null ? null : rule.getComparisonOperator().name(),
                rule.getComparisonValue(), rule.getConditionTree(), rule.getSourceDeviceName(), rule.getSceneName(),
                rule.getCooldownSeconds()));
    }

    public AssistantToolDtos.ToolEnvelope listRecommendations(AssistantToolContextService.ContextRecord context) {
        Property property = authorized(context);
        Map<Long, String> roomNames = rooms.findByPropertyId(property.getId()).stream().collect(Collectors.toMap(Room::getId, Room::getName, (a,b)->a));
        Set<Long> authorizedDeviceIds = authorizedDeviceIds(context);
        Map<Long, String> deviceNames = devices.findByPropertyId(property.getId()).stream()
                .filter(device -> authorizedDeviceIds.contains(device.getId()))
                .collect(Collectors.toMap(ControllableDevice::getId, ControllableDevice::getDisplayName, (a,b)->a));
        List<AssistantToolDtos.RecommendationView> result = recommendations.list(context.ownerId(), property.getId(), null, null, 100).stream()
                .map(item -> recommendationView(item, roomNames, deviceNames)).toList();
        return success("list_recommendations", result);
    }

    /**
     * Compose a bounded explanation from the authorized recommendation
     * projection.  This is read-only: it never calls ML, feedback, schedule,
     * or mutation services and never exposes model/credential internals.
     */
    public AssistantToolDtos.ToolEnvelope recommendationExplanation(
            AssistantToolContextService.ContextRecord context,
            AssistantToolDtos.RecommendationExplanationInput input) {
        Property property = authorized(context);
        if (input == null || input.recommendationReference() == null || input.recommendationReference().isBlank()) {
            return new AssistantToolDtos.ToolEnvelope(AssistantToolRegistry.API_VERSION,
                    "get_recommendation_explanation", "NOT_FOUND", null, List.of(), "Recommendation not found");
        }
        String reference = input.recommendationReference().trim();
        String idText = reference.startsWith("recommendation:") ? reference.substring("recommendation:".length()) : reference;
        final Long recommendationId;
        try {
            recommendationId = Long.valueOf(idText);
        } catch (NumberFormatException ex) {
            return new AssistantToolDtos.ToolEnvelope(AssistantToolRegistry.API_VERSION,
                    "get_recommendation_explanation", "NOT_FOUND", null, List.of(), "Recommendation not found");
        }
        RecommendationResponse item;
        try {
            item = recommendations.get(context.ownerId(), property.getId(), recommendationId);
        } catch (CustomException ex) {
            // Do not reveal whether an out-of-scope recommendation exists.
            return new AssistantToolDtos.ToolEnvelope(AssistantToolRegistry.API_VERSION,
                    "get_recommendation_explanation", "NOT_FOUND", null, List.of(), "Recommendation not found");
        }
        String deviceName = item.deviceId() == null ? "the device" : devices.findByIdAndPropertyId(item.deviceId(), property.getId()).map(ControllableDevice::getDisplayName).orElse("the device");
        String roomName = item.roomId() == null ? null : rooms.findByIdAndPropertyId(item.roomId(), property.getId()).map(Room::getName).orElse(null);
        var evidence = explanationService.compose("recommendation:" + item.id(), item, deviceName, roomName);
        return success("get_recommendation_explanation", evidence);
    }

    private Property authorized(AssistantToolContextService.ContextRecord context) {
        if (context == null) throw new CustomException("Assistant context required", HttpStatus.UNAUTHORIZED, "ASSISTANT_CONTEXT_REQUIRED");
        return access.getAuthorizedPropertyForOwner(context.ownerId(), context.propertyId());
    }

    private Set<Long> authorizedDeviceIds(AssistantToolContextService.ContextRecord context) {
        return deviceAuthorization.resolveOwnerDevicesBatch(context.ownerId()).stream()
                .filter(item -> Objects.equals(item.getPropertyId(), context.propertyId()) && Boolean.TRUE.equals(item.getCanView()))
                .map(com.casahost.backend.devices.dto.OwnerDeviceResponse::getId)
                .filter(Objects::nonNull).collect(Collectors.toSet());
    }

    private AssistantToolDtos.DeviceView deviceView(ControllableDevice device) {
        String room = device.getRoomId() == null ? null : rooms.findByIdAndPropertyId(device.getRoomId(), device.getPropertyId()).map(Room::getName).orElse(null);
        List<String> caps = device.getCapabilities() == null ? List.of() : device.getCapabilities().stream().filter(Objects::nonNull).map(DeviceCapability::getCapabilityCode).filter(Objects::nonNull).map(Enum::name).sorted().toList();
        return new AssistantToolDtos.DeviceView(device.getDisplayName(), device.getDisplayName(), room,
                device.getDeviceType() == null ? "UNKNOWN" : device.getDeviceType().name(), caps,
                device.getConfigurationStatus() == null ? "UNKNOWN" : device.getConfigurationStatus().name());
    }

    private AssistantToolDtos.DeviceStateView stateView(ControllableDevice device, DeviceOperationalState state) {
        if (state == null || state.getLastConfirmedAt() == null) return new AssistantToolDtos.DeviceStateView(device.getDisplayName(), "UNKNOWN", Map.of(), 0L, null);
        String status = state.getLastConfirmedAt().isBefore(Instant.now().minusSeconds(300)) ? "STALE" : "KNOWN";
        Map<String, Object> safe = Map.of();
        try {
            JsonNode node = mapper.readTree(state.getStatePayload() == null ? "{}" : state.getStatePayload());
            Map<String, Object> values = new LinkedHashMap<>();
            Set<String> allowed = Set.of("power", "state", "temperature", "brightness", "position", "mode", "lock");
            node.fields().forEachRemaining(entry -> {
                if (allowed.contains(entry.getKey()) && entry.getValue().isValueNode()) values.put(entry.getKey(), entry.getValue().isNumber() ? entry.getValue().numberValue() : entry.getValue().asText());
            });
            safe = Map.copyOf(values);
        } catch (Exception ignored) { status = "UNKNOWN"; }
        return new AssistantToolDtos.DeviceStateView(device.getDisplayName(), status, safe, state.getStateRevision(), state.getLastConfirmedAt());
    }

    private AssistantToolDtos.ScheduleView scheduleView(ScheduleSummaryResponse item) {
        return new AssistantToolDtos.ScheduleView("schedule:" + item.getId(), item.getName(), item.getSceneName(), item.getSceneName() == null ? null : "scene action",
                item.getLocalTime() == null ? null : item.getLocalTime().toString(), item.getTimezone(), item.getRecurrenceType() == null ? null : item.getRecurrenceType().name(),
                item.getDaysOfWeek() == null ? List.of() : item.getDaysOfWeek().stream().map(Enum::name).toList(), item.isEnabled());
    }

    private AssistantToolDtos.SceneView sceneView(SceneSummaryResponse item) { return new AssistantToolDtos.SceneView("scene:" + item.getId(), item.getName(), item.getDescription(), item.isActive(), item.getActionCount(), item.getEnabledActionCount()); }

    private AssistantToolDtos.RecommendationView recommendationView(RecommendationResponse item, Map<Long,String> rooms, Map<Long,String> devices) {
        Map<String,Object> explanation = item.explanation() == null ? Map.of() : item.explanation().entrySet().stream()
                .filter(e -> e.getKey() != null && (e.getValue() instanceof String || e.getValue() instanceof Number || e.getValue() instanceof Boolean))
                .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue, (a,b)->a, LinkedHashMap::new));
        return new AssistantToolDtos.RecommendationView("recommendation:" + item.id(), item.type() == null ? "UNKNOWN" : item.type().name(), item.status() == null ? "UNKNOWN" : item.status().name(),
                devices.get(item.deviceId()), rooms.get(item.roomId()), item.normalizedAction(), item.suggestedLocalTime(), Map.copyOf(explanation));
    }


    private boolean matchesDeviceType(ControllableDevice device, String value) {
        String needle = normalize(value);
        String type = device.getDeviceType() == null ? "" : normalize(device.getDeviceType().name());
        return type.equals(needle) || (needle.contains("light") || needle.contains("daw") || needle.equals("do") || needle.equals("dou") || needle.contains("lumiere") || needle.contains("ضو") || needle.contains("نور")) && "light".equals(type)
                || (needle.contains("clim") || needle.contains("air") || needle.contains("مكيف")) && "airconditioner".equals(type)
                || (needle.contains("curtain") || needle.contains("rideau") || needle.contains("ريدو")) && "curtain".equals(type);
    }
    private boolean matchesDevice(ControllableDevice device, String value) {
        String needle = normalize(value);
        return normalize(device.getDisplayName()).equals(needle) || normalize(device.getDisplayName()).contains(needle) || matchesDeviceType(device, needle);
    }
    private Resolution<Room> resolveRoom(List<Room> values, String reference) {
        String needle = normalize(reference);
        List<Room> matches = values.stream().filter(room -> {
            String name = normalize(room.getName());
            String type = room.getType() == null ? "" : normalize(room.getType().name());
            return name.equals(needle) || name.contains(needle) || type.equals(needle)
                    || (needle.contains("bitn3as") || needle.contains("bitn3ass") || needle.contains("bitneass") || needle.contains("bitne3as") || needle.equals("bedroom") || needle.equals("chambre") || needle.contains("بيتالنعاس") || needle.contains("غرفةالنوم")) && type.contains("bedroom")
                    || (needle.equals("salon") || needle.equals("livingroom") || needle.contains("صالون")) && (type.contains("living") || name.contains("salon"));
        }).toList();
        return new Resolution<>(matches);
    }
    private String normalize(String value) {
        if (value == null) return "";
        String stripped = Normalizer.normalize(value, Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return stripped.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]", "");
    }
    private AssistantToolDtos.ToolEnvelope success(String name, Object data) { return new AssistantToolDtos.ToolEnvelope(AssistantToolRegistry.API_VERSION, name, "SUCCESS", data, List.of(), null); }
    private AssistantToolDtos.ToolEnvelope roomEnvelope(String name, Resolution<?> resolution) { return new AssistantToolDtos.ToolEnvelope(AssistantToolRegistry.API_VERSION, name, resolution.matches().isEmpty() ? "NOT_FOUND" : "AMBIGUOUS", null, resolution.names(), resolution.matches().isEmpty() ? "Room not found" : "More than one room matches"); }
    private record Resolution<T>(List<T> matches) {
        boolean isSingle() { return matches.size() == 1; }
        T value() { return matches.get(0); }
        List<String> names() { return matches.stream().map(v -> v instanceof Room room ? room.getName() : String.valueOf(v)).limit(10).toList(); }
    }
}
