package com.casahost.backend.activity.service;

import com.casahost.backend.activity.dto.OwnerActivityActionResponse;
import com.casahost.backend.activity.dto.OwnerActivityDetailResponse;
import com.casahost.backend.activity.dto.OwnerActivityPageResponse;
import com.casahost.backend.activity.dto.OwnerActivitySummaryResponse;
import com.casahost.backend.activity.entity.ActivityCategory;
import com.casahost.backend.activity.entity.ActivityOrigin;
import com.casahost.backend.activity.entity.ActivityOutcome;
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
import com.casahost.backend.rules.entity.RuleExecution;
import com.casahost.backend.rules.entity.RuleExecutionStatus;
import com.casahost.backend.rules.repository.RuleExecutionRepository;
import com.casahost.backend.schedules.entity.ScheduleRun;
import com.casahost.backend.schedules.entity.ScheduleRunStatus;
import com.casahost.backend.schedules.repository.ScheduleRunRepository;
import com.casahost.backend.scenes.entity.SceneExecution;
import com.casahost.backend.scenes.entity.SceneExecutionAction;
import com.casahost.backend.scenes.repository.SceneExecutionActionRepository;
import com.casahost.backend.scenes.repository.SceneExecutionRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * Property-scoped unified Activity projection over authoritative execution
 * tables.  This service is read-only: it never creates a second business
 * history or changes source-domain state.
 */
@Service
@RequiredArgsConstructor
public class OwnerActivityService {

    private static final int DEFAULT_PAGE_SIZE = 20;
    private static final int MAX_PAGE_SIZE = 100;
    private static final int DEVICE_RANK = 1;
    private static final int SCENE_RANK = 2;
    private static final int AUTOMATION_RANK = 3;
    private static final int SCHEDULE_RANK = 4;
    /**
     * PostgreSQL cannot infer the type of a null bind used by the cursor
     * predicates.  The initial page therefore uses a typed, in-range
     * timestamp sentinel instead of binding null; subsequent pages use the
     * decoded cursor values unchanged.
     */
    private static final Instant INITIAL_CURSOR_TIME = Instant.parse("9999-12-31T23:59:59.999999Z");
    private static final DateTimeFormatter HUMAN_TIME = DateTimeFormatter.ofPattern("MMM d, yyyy 'at' h:mm a", Locale.ENGLISH)
            .withZone(ZoneId.systemDefault());

    private final DeviceCommandRepository deviceCommandRepository;
    private final ControllableDeviceRepository controllableDeviceRepository;
    private final RoomRepository roomRepository;
    private final SceneExecutionRepository sceneExecutionRepository;
    private final SceneExecutionActionRepository sceneExecutionActionRepository;
    private final RuleExecutionRepository ruleExecutionRepository;
    private final ScheduleRunRepository scheduleRunRepository;
    private final OwnerPropertyAccessService ownerPropertyAccessService;
    private final ObjectMapper objectMapper;

    @Transactional(readOnly = true)
    public OwnerActivityPageResponse list(Long userId, Long propertyId, String category, int limit, String cursor) {
        Property property = ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        ActivityCategory parsedCategory = parseCategory(category);
        int pageSize = Math.min(Math.max(1, limit <= 0 ? DEFAULT_PAGE_SIZE : limit), MAX_PAGE_SIZE);
        Cursor parsedCursor = decodeCursor(cursor);

        List<SourceCandidate> candidates = new ArrayList<>();
        PageRequest request = PageRequest.of(0, pageSize + 1);
        if (parsedCategory == ActivityCategory.ALL || parsedCategory == ActivityCategory.DEVICE) {
            deviceCommandRepository.findActivityCandidates(propertyId, time(parsedCursor), rank(parsedCursor), id(parsedCursor), request)
                    .forEach(command -> candidates.add(new SourceCandidate(ActivityCategory.DEVICE, ActivityOrigin.MANUAL,
                            DEVICE_RANK, command.getId(), command.getRequestedAt(), command)));
        }
        if (parsedCategory == ActivityCategory.ALL || parsedCategory == ActivityCategory.SCENE) {
            sceneExecutionRepository.findActivityCandidates(propertyId, time(parsedCursor), rank(parsedCursor), id(parsedCursor), request)
                    .forEach(execution -> candidates.add(new SourceCandidate(ActivityCategory.SCENE, ActivityOrigin.MANUAL,
                            SCENE_RANK, execution.getId(), execution.getRequestedAt(), execution)));
        }
        if (parsedCategory == ActivityCategory.ALL || parsedCategory == ActivityCategory.AUTOMATION) {
            ruleExecutionRepository.findActivityCandidates(propertyId, time(parsedCursor), rank(parsedCursor), id(parsedCursor), request)
                    .forEach(execution -> candidates.add(new SourceCandidate(ActivityCategory.AUTOMATION, ActivityOrigin.AUTOMATION,
                            AUTOMATION_RANK, execution.getId(), execution.getTriggeredAt(), execution)));
        }
        if (parsedCategory == ActivityCategory.ALL || parsedCategory == ActivityCategory.SCHEDULE) {
            scheduleRunRepository.findActivityCandidates(propertyId, time(parsedCursor), rank(parsedCursor), id(parsedCursor), request)
                    .forEach(run -> candidates.add(new SourceCandidate(ActivityCategory.SCHEDULE, ActivityOrigin.SCHEDULE,
                            SCHEDULE_RANK, run.getId(), run.getPlannedAt(), run)));
        }

        // Source queries are property-scoped already; keep this defensive
        // consistency check before pagination so a malformed historical row
        // cannot consume a cursor slot or hide the next valid activity.
        List<SourceCandidate> consistentCandidates = new ArrayList<>(candidates.stream()
                .filter(candidate -> isPropertyConsistent(candidate, property.getId()))
                .toList());
        consistentCandidates.sort(SOURCE_ORDER);
        boolean hasMore = consistentCandidates.size() > pageSize;
        List<SourceCandidate> selected = consistentCandidates.stream().limit(pageSize).toList();
        Map<Long, ControllableDevice> devices = loadDevices(propertyId, selected);
        Map<Long, String> rooms = loadRooms(propertyId, devices.values());
        Map<Long, ActionCounts> actionCounts = loadActionCounts(selected);

        List<OwnerActivitySummaryResponse> items = selected.stream()
                .map(candidate -> toSummary(candidate, property, userId, devices, rooms, actionCounts))
                .filter(Objects::nonNull)
                .toList();
        String nextCursor = hasMore && !selected.isEmpty() ? encodeCursor(selected.get(selected.size() - 1)) : null;
        return OwnerActivityPageResponse.builder().items(items).nextCursor(nextCursor).hasMore(hasMore).build();
    }

    @Transactional(readOnly = true)
    public OwnerActivityDetailResponse get(Long userId, Long propertyId, String activityKey) {
        Property property = ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        SourceKey source = parseActivityKey(activityKey);
        return switch (source.category()) {
            case DEVICE -> deviceDetail(userId, property, source.id());
            case SCENE -> sceneDetail(userId, property, source.id());
            case AUTOMATION -> automationDetail(userId, property, source.id());
            case SCHEDULE -> scheduleDetail(userId, property, source.id());
            case ALL -> throw notFound();
        };
    }

    private OwnerActivitySummaryResponse toSummary(SourceCandidate candidate, Property property, Long userId,
                                                    Map<Long, ControllableDevice> devices,
                                                    Map<Long, String> rooms,
                                                    Map<Long, ActionCounts> actionCounts) {
        String key = key(candidate.category(), candidate.id());
        if (candidate.source() instanceof DeviceCommand command) {
            ControllableDevice device = devices.get(command.getControllableDeviceId());
            if (device == null) return null;
            String action = actionLabel(command.getCapabilityCode(), command.getParameters());
            return OwnerActivitySummaryResponse.builder()
                    .activityKey(key).category(ActivityCategory.DEVICE).origin(ActivityOrigin.MANUAL)
                    .outcome(deviceOutcome(command.getStatus())).title(device.getDisplayName() + " " + action)
                    .summary("Controlled manually by " + actorLabel(userId, command.getRequestedByUserId()))
                    .occurredAt(command.getRequestedAt()).actorLabel(actorLabel(userId, command.getRequestedByUserId()))
                    .propertyId(property.getId()).propertyName(property.getName()).contextLabel(rooms.get(device.getRoomId()))
                    .relatedResourceType("DEVICE").relatedResourceId(device.getId()).relatedResourceName(device.getDisplayName())
                    .iconKey(device.getDeviceType() == null ? null : device.getDeviceType().name())
                    .actionCount(1).completedActionCount(isTerminal(command.getStatus()) ? 1 : 0).build();
        }
        if (candidate.source() instanceof SceneExecution execution) {
            ActionCounts counts = actionCounts.get(execution.getId());
            String name = execution.getScene() == null ? "Scene" : execution.getScene().getName();
            return OwnerActivitySummaryResponse.builder()
                    .activityKey(key).category(ActivityCategory.SCENE).origin(ActivityOrigin.MANUAL)
                    .outcome(sceneOutcome(execution.getStatus())).title(name + " scene")
                    .summary("Started manually by " + actorLabel(userId, execution.getRequestedBy() == null ? null : execution.getRequestedBy().getId()))
                    .occurredAt(execution.getRequestedAt()).actorLabel(actorLabel(userId, execution.getRequestedBy() == null ? null : execution.getRequestedBy().getId()))
                    .propertyId(property.getId()).propertyName(property.getName()).relatedResourceType("SCENE")
                    .relatedResourceId(execution.getScene() == null ? null : execution.getScene().getId()).relatedResourceName(name)
                    .iconKey(execution.getScene() == null ? null : execution.getScene().getIconKey())
                    .actionCount(counts == null ? null : counts.total()).completedActionCount(counts == null ? null : counts.completed()).build();
        }
        if (candidate.source() instanceof RuleExecution execution) {
            ActionCounts counts = linkedCounts(execution.getSceneExecution(), actionCounts);
            String name = execution.getRule() == null ? "Automation" : execution.getRule().getName();
            String sceneName = execution.getRule() == null || execution.getRule().getScene() == null ? null : execution.getRule().getScene().getName();
            return OwnerActivitySummaryResponse.builder()
                    .activityKey(key).category(ActivityCategory.AUTOMATION).origin(ActivityOrigin.AUTOMATION)
                    .outcome(ruleOutcome(execution.getStatus())).title(name + " automation")
                    .summary(triggerSummary(execution, sceneName)).occurredAt(execution.getTriggeredAt())
                    .actorLabel("Automation").propertyId(property.getId()).propertyName(property.getName())
                    .relatedResourceType("AUTOMATION").relatedResourceId(execution.getRule() == null ? null : execution.getRule().getId())
                    .relatedResourceName(name).iconKey(execution.getRule() == null ? null : execution.getRule().getIconKey())
                    .actionCount(counts == null ? null : counts.total()).completedActionCount(counts == null ? null : counts.completed()).build();
        }
        if (candidate.source() instanceof ScheduleRun run) {
            ActionCounts counts = linkedCounts(run.getSceneExecution(), actionCounts);
            String name = run.getSchedule() == null ? "Schedule" : run.getSchedule().getName();
            String sceneName = run.getSchedule() == null || run.getSchedule().getScene() == null ? null : run.getSchedule().getScene().getName();
            return OwnerActivitySummaryResponse.builder()
                    .activityKey(key).category(ActivityCategory.SCHEDULE).origin(ActivityOrigin.SCHEDULE)
                    .outcome(scheduleOutcome(run.getStatus())).title(name + " schedule")
                    .summary("Scheduled for " + humanTime(run.getPlannedAt()) + (sceneName == null ? "" : " · " + sceneName))
                    .occurredAt(run.getPlannedAt()).actorLabel("Schedule").propertyId(property.getId()).propertyName(property.getName())
                    .relatedResourceType("SCHEDULE").relatedResourceId(run.getSchedule() == null ? null : run.getSchedule().getId())
                    .relatedResourceName(name).iconKey(run.getSchedule() == null ? null : run.getSchedule().getIconKey())
                    .actionCount(counts == null ? null : counts.total()).completedActionCount(counts == null ? null : counts.completed()).build();
        }
        return null;
    }

    private OwnerActivityDetailResponse deviceDetail(Long userId, Property property, Long id) {
        DeviceCommand command = deviceCommandRepository.findDirectActivityById(id, property.getId()).orElseThrow(this::notFound);
        ControllableDevice device = controllableDeviceRepository.findByIdAndPropertyId(command.getControllableDeviceId(), property.getId())
                .orElseThrow(this::notFound);
        String room = device.getRoomId() == null ? null : roomRepository.findByIdAndPropertyId(device.getRoomId(), property.getId()).map(Room::getName).orElse(null);
        String action = actionLabel(command.getCapabilityCode(), command.getParameters());
        return OwnerActivityDetailResponse.builder()
                .activityKey(key(ActivityCategory.DEVICE, command.getId())).category(ActivityCategory.DEVICE).origin(ActivityOrigin.MANUAL)
                .outcome(deviceOutcome(command.getStatus())).title(device.getDisplayName() + " " + action)
                .description("A device was controlled manually.").occurredAt(command.getRequestedAt()).startedAt(command.getSentAt())
                .completedAt(command.getCompletedAt()).durationMs(duration(command.getSentAt(), command.getCompletedAt()))
                .actorLabel(actorLabel(userId, command.getRequestedByUserId())).propertyId(property.getId()).propertyName(property.getName())
                .roomName(room).deviceName(device.getDisplayName()).failureMessage(safeFailure(command.getFailureCode()))
                .actionCount(1).completedActionCount(isTerminal(command.getStatus()) ? 1 : 0)
                .relatedResourceType("DEVICE").relatedResourceId(device.getId()).relatedResourceName(device.getDisplayName())
                .iconKey(device.getDeviceType() == null ? null : device.getDeviceType().name()).build();
    }

    private OwnerActivityDetailResponse sceneDetail(Long userId, Property property, Long id) {
        SceneExecution execution = sceneExecutionRepository.findActivityByIdAndProperty(id, property.getId()).orElseThrow(this::notFound);
        if (!isStandaloneManual(execution)) throw notFound();
        return sceneDetailResponse(userId, property, execution, ActivityCategory.SCENE, ActivityOrigin.MANUAL,
                execution.getScene() == null ? "Scene" : execution.getScene().getName(), null, null, id);
    }

    private OwnerActivityDetailResponse automationDetail(Long userId, Property property, Long id) {
        RuleExecution execution = ruleExecutionRepository.findActivityByIdAndProperty(id, property.getId()).orElseThrow(this::notFound);
        String automationName = execution.getRule() == null ? "Automation" : execution.getRule().getName();
        SceneExecution sceneExecution = execution.getSceneExecution();
        ensureLinkedProperty(property, sceneExecution);
        if (execution.getRule() != null && execution.getRule().getProperty() != null
                && !Objects.equals(property.getId(), execution.getRule().getProperty().getId())) throw notFound();
        if (execution.getRule() != null && execution.getRule().getScene() != null && sceneExecution != null
                && sceneExecution.getScene() != null
                && !Objects.equals(execution.getRule().getScene().getId(), sceneExecution.getScene().getId())) throw notFound();
        OwnerActivityDetailResponse base = sceneDetailResponse(userId, property, sceneExecution, ActivityCategory.AUTOMATION,
                ActivityOrigin.AUTOMATION, automationName + " automation", automationName,
                triggerSummary(execution, null), execution.getId());
        String sceneName = execution.getRule() == null || execution.getRule().getScene() == null
                ? null : execution.getRule().getScene().getName();
        return OwnerActivityDetailResponse.builder()
                .activityKey(key(ActivityCategory.AUTOMATION, execution.getId()))
                .category(ActivityCategory.AUTOMATION).origin(ActivityOrigin.AUTOMATION).outcome(ruleOutcome(execution.getStatus()))
                .title(automationName + " automation").description("An automation was triggered.")
                .occurredAt(execution.getTriggeredAt()).startedAt(execution.getStartedAt()).completedAt(execution.getCompletedAt())
                .durationMs(duration(execution.getStartedAt(), execution.getCompletedAt())).actorLabel("Automation")
                .propertyId(property.getId()).propertyName(property.getName()).sceneName(sceneName).automationName(automationName)
                .triggerSummary(triggerSummary(execution, sceneName)).failureMessage(safeFailure(execution.getFailureCode()))
                .actionCount(base.getActionCount()).completedActionCount(base.getCompletedActionCount()).actions(base.getActions())
                .relatedResourceType("AUTOMATION").relatedResourceId(execution.getRule() == null ? null : execution.getRule().getId())
                .relatedResourceName(automationName).iconKey(execution.getRule() == null ? null : execution.getRule().getIconKey()).build();
    }

    private OwnerActivityDetailResponse scheduleDetail(Long userId, Property property, Long id) {
        ScheduleRun run = scheduleRunRepository.findActivityByIdAndProperty(id, property.getId()).orElseThrow(this::notFound);
        SceneExecution sceneExecution = run.getSceneExecution();
        ensureLinkedProperty(property, sceneExecution);
        if (run.getSchedule() != null && run.getSchedule().getProperty() != null
                && !Objects.equals(property.getId(), run.getSchedule().getProperty().getId())) throw notFound();
        if (run.getSchedule() != null && run.getSchedule().getScene() != null && sceneExecution != null
                && sceneExecution.getScene() != null
                && !Objects.equals(run.getSchedule().getScene().getId(), sceneExecution.getScene().getId())) throw notFound();
        String scheduleName = run.getSchedule() == null ? "Schedule" : run.getSchedule().getName();
        String sceneName = run.getSchedule() == null || run.getSchedule().getScene() == null ? null : run.getSchedule().getScene().getName();
        OwnerActivityDetailResponse base = sceneDetailResponse(userId, property, sceneExecution, ActivityCategory.SCHEDULE,
                ActivityOrigin.SCHEDULE, scheduleName + " schedule", null, "Scheduled for " + humanTime(run.getPlannedAt()), run.getId());
        return OwnerActivityDetailResponse.builder()
                .activityKey(base.getActivityKey()).category(base.getCategory()).origin(base.getOrigin()).outcome(scheduleOutcome(run.getStatus()))
                .title(scheduleName + " schedule").description(base.getDescription()).occurredAt(run.getPlannedAt())
                .plannedAt(run.getPlannedAt()).startedAt(run.getStartedAt()).completedAt(run.getCompletedAt())
                .durationMs(duration(run.getStartedAt(), run.getCompletedAt())).actorLabel("Schedule")
                .propertyId(property.getId()).propertyName(property.getName()).sceneName(sceneName).scheduleName(scheduleName)
                .triggerSummary("Scheduled for " + humanTime(run.getPlannedAt())).failureMessage(safeFailure(run.getFailureCode()))
                .actionCount(base.getActionCount()).completedActionCount(base.getCompletedActionCount()).actions(base.getActions())
                .relatedResourceType("SCHEDULE").relatedResourceId(run.getSchedule() == null ? null : run.getSchedule().getId())
                .relatedResourceName(scheduleName).iconKey(run.getSchedule() == null ? null : run.getSchedule().getIconKey()).build();
    }

    private OwnerActivityDetailResponse sceneDetailResponse(Long userId, Property property, SceneExecution execution,
                                                             ActivityCategory category, ActivityOrigin origin, String title,
                                                             String automationName, String triggerSummary,
                                                             Long activityId) {
        if (execution == null) {
            return OwnerActivityDetailResponse.builder().activityKey(key(category, activityId == null ? 0L : activityId))
                    .category(category).origin(origin).outcome(category == ActivityCategory.SCHEDULE ? ActivityOutcome.RUNNING : ActivityOutcome.FAILED)
                    .title(title).propertyId(property.getId()).propertyName(property.getName()).automationName(automationName)
                    .triggerSummary(triggerSummary).actions(List.of()).actionCount(0).completedActionCount(0).build();
        }
        List<SceneExecutionAction> actions = sceneExecutionActionRepository.findBySceneExecutionIdOrderByExecutionOrderAsc(execution.getId());
        Set<Long> deviceIds = actions.stream().map(action -> action.getControllableDevice() == null ? null : action.getControllableDevice().getId())
                .filter(Objects::nonNull).collect(java.util.stream.Collectors.toSet());
        Map<Long, ControllableDevice> deviceMap = controllableDeviceRepository.findAllById(deviceIds).stream()
                .filter(device -> Objects.equals(device.getPropertyId(), property.getId())).collect(java.util.stream.Collectors.toMap(ControllableDevice::getId, d -> d));
        Map<Long, String> roomMap = loadRooms(property.getId(), deviceMap.values());
        List<OwnerActivityActionResponse> childActions = actions.stream().map(action -> actionResponse(action, deviceMap, roomMap)).toList();
        int completed = (int) actions.stream().filter(action -> isTerminalAction(action.getStatus())).count();
        String sceneName = execution.getScene() == null ? null : execution.getScene().getName();
        return OwnerActivityDetailResponse.builder()
                .activityKey(key(category, activityId == null ? execution.getId() : activityId))
                .category(category).origin(origin).outcome(sceneOutcome(execution.getStatus())).title(title)
                .description(category == ActivityCategory.SCENE ? "A scene was started manually." : null)
                .occurredAt(execution.getRequestedAt()).startedAt(execution.getStartedAt()).completedAt(execution.getCompletedAt())
                .durationMs(duration(execution.getStartedAt(), execution.getCompletedAt()))
                .actorLabel(category == ActivityCategory.SCENE ? actorLabel(userId, execution.getRequestedBy() == null ? null : execution.getRequestedBy().getId()) : "Automation")
                .propertyId(property.getId()).propertyName(property.getName()).sceneName(sceneName).automationName(automationName)
                .triggerSummary(triggerSummary).failureMessage(safeFailure(execution.getFailureCode()))
                .actionCount(actions.size()).completedActionCount(completed).actions(childActions)
                .relatedResourceType(category == ActivityCategory.SCENE ? "SCENE" : category.name())
                .relatedResourceId(category == ActivityCategory.SCENE ? (execution.getScene() == null ? null : execution.getScene().getId()) : null)
                .relatedResourceName(category == ActivityCategory.SCENE ? sceneName : title).iconKey(execution.getScene() == null ? null : execution.getScene().getIconKey())
                .build();
    }

    private OwnerActivityActionResponse actionResponse(SceneExecutionAction action, Map<Long, ControllableDevice> devices,
                                                       Map<Long, String> rooms) {
        ControllableDevice device = action.getControllableDevice() == null ? null : devices.get(action.getControllableDevice().getId());
        // The action snapshot is useful for historical display, but never let
        // a stale/cross-property snapshot become an information-leak path.
        // The device map was loaded and filtered for the authorized property.
        String name = device == null ? "Device" : device.getDisplayName();
        String room = device == null ? null : rooms.get(device.getRoomId());
        ActivityOutcome outcome = actionOutcome(action.getStatus());
        return OwnerActivityActionResponse.builder().deviceName(name).roomName(room)
                .actionLabel(actionLabel(action.getCapabilityCode(), action.getParametersJson()))
                .resultLabel(resultLabel(action.getStatus())).outcome(outcome).startedAt(action.getStartedAt())
                .completedAt(action.getCompletedAt()).safeFailureMessage(safeFailure(action.getFailureCode())).build();
    }

    private Map<Long, ControllableDevice> loadDevices(Long propertyId, Collection<SourceCandidate> candidates) {
        Set<Long> ids = candidates.stream().filter(c -> c.source() instanceof DeviceCommand)
                .map(c -> ((DeviceCommand) c.source()).getControllableDeviceId()).filter(Objects::nonNull).collect(java.util.stream.Collectors.toSet());
        if (ids.isEmpty()) return Map.of();
        return controllableDeviceRepository.findAllById(ids).stream().filter(d -> Objects.equals(propertyId, d.getPropertyId()))
                .collect(java.util.stream.Collectors.toMap(ControllableDevice::getId, d -> d));
    }

    private boolean isPropertyConsistent(SourceCandidate candidate, Long propertyId) {
        if (candidate.source() instanceof DeviceCommand) {
            return true; // The candidate query resolves the device property in SQL.
        }
        if (candidate.source() instanceof SceneExecution execution) {
            return execution.getProperty() != null && Objects.equals(execution.getProperty().getId(), propertyId)
                    && execution.getScene() != null && execution.getScene().getProperty() != null
                    && Objects.equals(execution.getScene().getProperty().getId(), propertyId);
        }
        if (candidate.source() instanceof RuleExecution execution) {
            if (execution.getProperty() == null || !Objects.equals(execution.getProperty().getId(), propertyId)
                    || execution.getRule() == null || execution.getRule().getProperty() == null
                    || !Objects.equals(execution.getRule().getProperty().getId(), propertyId)
                    || execution.getRule().getScene() == null || execution.getRule().getScene().getProperty() == null
                    || !Objects.equals(execution.getRule().getScene().getProperty().getId(), propertyId)) return false;
            return execution.getSceneExecution() == null || (execution.getSceneExecution().getProperty() != null
                    && Objects.equals(execution.getSceneExecution().getProperty().getId(), propertyId)
                    && execution.getSceneExecution().getScene() != null
                    && Objects.equals(execution.getRule().getScene().getId(), execution.getSceneExecution().getScene().getId()));
        }
        if (candidate.source() instanceof ScheduleRun run) {
            if (run.getProperty() == null || !Objects.equals(run.getProperty().getId(), propertyId)
                    || run.getSchedule() == null || run.getSchedule().getProperty() == null
                    || !Objects.equals(run.getSchedule().getProperty().getId(), propertyId)
                    || run.getSchedule().getScene() == null || run.getSchedule().getScene().getProperty() == null
                    || !Objects.equals(run.getSchedule().getScene().getProperty().getId(), propertyId)) return false;
            return run.getSceneExecution() == null || (run.getSceneExecution().getProperty() != null
                    && Objects.equals(run.getSceneExecution().getProperty().getId(), propertyId)
                    && run.getSceneExecution().getScene() != null
                    && Objects.equals(run.getSchedule().getScene().getId(), run.getSceneExecution().getScene().getId()));
        }
        return false;
    }

    private Map<Long, String> loadRooms(Long propertyId, Collection<ControllableDevice> devices) {
        if (devices.isEmpty()) return Map.of();
        Map<Long, String> names = new HashMap<>();
        roomRepository.findByPropertyId(propertyId).forEach(room -> names.put(room.getId(), room.getName()));
        return names;
    }

    private Map<Long, ActionCounts> loadActionCounts(Collection<SourceCandidate> candidates) {
        Set<Long> executionIds = candidates.stream().map(c -> {
            if (c.source() instanceof SceneExecution execution) return execution.getId();
            if (c.source() instanceof RuleExecution execution && execution.getSceneExecution() != null) return execution.getSceneExecution().getId();
            if (c.source() instanceof ScheduleRun run && run.getSceneExecution() != null) return run.getSceneExecution().getId();
            return null;
        }).filter(Objects::nonNull).collect(java.util.stream.Collectors.toSet());
        if (executionIds.isEmpty()) return Map.of();
        Map<Long, ActionCounts> result = new HashMap<>();
        // A valid execution with no action rows still has an authoritative
        // count of zero.  Keeping that value in the summary avoids turning a
        // real empty execution into an ambiguous null projection.
        executionIds.forEach(executionId -> result.put(executionId, new ActionCounts(0, 0, 0)));
        sceneExecutionActionRepository.countBySceneExecutionIdIn(executionIds).forEach(row -> {
            long total = ((Number) row[1]).longValue();
            long completed = row[2] == null ? 0 : ((Number) row[2]).longValue();
            long failed = row[3] == null ? 0 : ((Number) row[3]).longValue();
            result.put(((Number) row[0]).longValue(), new ActionCounts((int) total, (int) completed, (int) failed));
        });
        return result;
    }

    private static ActionCounts linkedCounts(SceneExecution execution, Map<Long, ActionCounts> counts) {
        return execution == null ? null : counts.get(execution.getId());
    }

    private void ensureLinkedProperty(Property property, SceneExecution execution) {
        if (execution != null && execution.getProperty() != null && !Objects.equals(property.getId(), execution.getProperty().getId())) {
            throw notFound();
        }
        if (execution != null && execution.getScene() != null && execution.getScene().getProperty() != null
                && !Objects.equals(property.getId(), execution.getScene().getProperty().getId())) {
            throw notFound();
        }
    }

    private static boolean isStandaloneManual(SceneExecution execution) {
        return execution.getOriginType() == com.casahost.backend.automation.AutomationOriginType.MANUAL
                && execution.getOriginScheduleRunId() == null && execution.getOriginRuleExecutionId() == null;
    }

    private static String key(ActivityCategory category, Long id) {
        return switch (category) {
            case DEVICE -> "device:" + id;
            case SCENE -> "scene:" + id;
            case AUTOMATION -> "automation:" + id;
            case SCHEDULE -> "schedule:" + id;
            case ALL -> throw new IllegalArgumentException("ALL has no activity identity");
        };
    }

    private ActivityCategory parseCategory(String value) {
        if (value == null || value.isBlank()) return ActivityCategory.ALL;
        try {
            return ActivityCategory.valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new CustomException("Unsupported Activity category", HttpStatus.BAD_REQUEST, "INVALID_ACTIVITY_CATEGORY");
        }
    }

    private SourceKey parseActivityKey(String value) {
        if (value == null || value.isBlank() || value.indexOf(':') <= 0 || value.indexOf(':') != value.lastIndexOf(':')) throw notFound();
        String prefix = value.substring(0, value.indexOf(':'));
        String rawId = value.substring(value.indexOf(':') + 1);
        try {
            long id = Long.parseLong(rawId);
            if (id <= 0) throw new NumberFormatException();
            return new SourceKey(ActivityCategory.valueOf(prefix.toUpperCase(Locale.ROOT)), id);
        } catch (IllegalArgumentException ex) {
            throw notFound();
        }
    }

    private String encodeCursor(SourceCandidate candidate) {
        try {
            String json = objectMapper.createObjectNode().put("occurredAt", candidate.occurredAt().toString())
                    .put("rank", candidate.rank()).put("id", candidate.id()).toString();
            return Base64.getUrlEncoder().withoutPadding().encodeToString(json.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ex) {
            throw new CustomException("Activity cursor could not be created", HttpStatus.INTERNAL_SERVER_ERROR, "ACTIVITY_CURSOR_ERROR");
        }
    }

    private Cursor decodeCursor(String encoded) {
        if (encoded == null || encoded.isBlank()) return null;
        try {
            JsonNode node = objectMapper.readTree(new String(Base64.getUrlDecoder().decode(encoded), StandardCharsets.UTF_8));
            Instant occurredAt = Instant.parse(node.path("occurredAt").asText());
            int rank = node.path("rank").asInt(0);
            long id = node.path("id").asLong(0);
            if (rank < DEVICE_RANK || rank > SCHEDULE_RANK || id <= 0) throw new IllegalArgumentException();
            return new Cursor(occurredAt, rank, id);
        } catch (Exception ex) {
            throw new CustomException("Activity cursor is invalid", HttpStatus.BAD_REQUEST, "INVALID_ACTIVITY_CURSOR");
        }
    }

    private static Instant time(Cursor cursor) { return cursor == null ? INITIAL_CURSOR_TIME : cursor.occurredAt(); }
    private static Integer rank(Cursor cursor) { return cursor == null ? 0 : cursor.rank(); }
    private static Long id(Cursor cursor) { return cursor == null ? 0L : cursor.id(); }

    private static final Comparator<SourceCandidate> SOURCE_ORDER = Comparator
            .comparing(SourceCandidate::occurredAt, Comparator.nullsLast(Comparator.reverseOrder()))
            .thenComparing(SourceCandidate::rank, Comparator.reverseOrder())
            .thenComparing(SourceCandidate::id, Comparator.reverseOrder());

    private static ActivityOutcome sceneOutcome(String status) {
        if (status == null) return ActivityOutcome.RUNNING;
        return switch (status.toUpperCase(Locale.ROOT)) {
            case "SUCCESS" -> ActivityOutcome.COMPLETED;
            case "PARTIAL_FAILURE" -> ActivityOutcome.PARTIAL;
            case "FAILED" -> ActivityOutcome.FAILED;
            case "PENDING", "RUNNING" -> ActivityOutcome.RUNNING;
            default -> ActivityOutcome.FAILED;
        };
    }

    private static ActivityOutcome ruleOutcome(RuleExecutionStatus status) {
        if (status == null) return ActivityOutcome.RUNNING;
        return switch (status) {
            case CLAIMED, TRIGGERED -> ActivityOutcome.RUNNING;
            case SUCCESS -> ActivityOutcome.COMPLETED;
            case FAILED -> ActivityOutcome.FAILED;
            case SKIPPED -> ActivityOutcome.SKIPPED;
        };
    }

    private static ActivityOutcome scheduleOutcome(ScheduleRunStatus status) {
        if (status == null) return ActivityOutcome.RUNNING;
        return switch (status) {
            case PENDING, CLAIMED, TRIGGERED -> ActivityOutcome.RUNNING;
            case SUCCESS -> ActivityOutcome.COMPLETED;
            case FAILED -> ActivityOutcome.FAILED;
            case SKIPPED -> ActivityOutcome.SKIPPED;
        };
    }

    private static ActivityOutcome deviceOutcome(CommandStatus status) {
        if (status == null || status == CommandStatus.PENDING || status == CommandStatus.SENT) return ActivityOutcome.RUNNING;
        return status == CommandStatus.SUCCESS ? ActivityOutcome.COMPLETED : ActivityOutcome.FAILED;
    }

    private static ActivityOutcome actionOutcome(String status) {
        if (status == null || status.equals("PENDING") || status.equals("RUNNING")) return ActivityOutcome.RUNNING;
        if (status.equals("SUCCESS")) return ActivityOutcome.COMPLETED;
        return status.equals("SKIPPED") ? ActivityOutcome.SKIPPED : ActivityOutcome.FAILED;
    }

    private static boolean isTerminal(CommandStatus status) {
        return status == CommandStatus.SUCCESS || status == CommandStatus.FAILED || status == CommandStatus.TIMEOUT || status == CommandStatus.REJECTED;
    }

    private static boolean isTerminalAction(String status) {
        // A skipped action is terminal, but it was not completed.  Keep the
        // detail projection aligned with the grouped summary query, which
        // counts only actions that actually reached a terminal execution
        // result.
        return status != null && Set.of("SUCCESS", "FAILED", "REJECTED", "TIMEOUT").contains(status);
    }

    private static String resultLabel(String status) {
        if (status == null || status.equals("PENDING") || status.equals("RUNNING")) return "Running";
        return switch (status) {
            case "SUCCESS" -> "Completed";
            case "TIMEOUT" -> "Timed out";
            case "REJECTED" -> "Couldn't run";
            case "SKIPPED" -> "Skipped";
            default -> "Failed";
        };
    }

    private String actionLabel(String capability, String rawParameters) {
        String code = capability == null ? "" : capability.toUpperCase(Locale.ROOT);
        JsonNode parameters = null;
        try { if (rawParameters != null) parameters = objectMapper.readTree(rawParameters); } catch (Exception ignored) { }
        return switch (code) {
            case "TURN_ON" -> "turned on";
            case "TURN_OFF" -> "turned off";
            case "LOCK" -> "locked";
            case "UNLOCK" -> "unlocked";
            case "OPEN" -> "opened";
            case "CLOSE" -> "closed";
            case "SET_TEMPERATURE" -> "set to " + value(parameters, "temperature", "°C");
            case "SET_BRIGHTNESS" -> "set brightness to " + value(parameters, "brightness", "%");
            case "SET_POSITION" -> "set position to " + value(parameters, "position", "%");
            case "SET_MODE" -> "set mode to " + value(parameters, "mode", "");
            case "SET_FAN_SPEED" -> "set fan speed to " + value(parameters, "fanSpeed", "");
            default -> "updated";
        };
    }

    private static String value(JsonNode parameters, String field, String suffix) {
        if (parameters == null || parameters.get(field) == null || parameters.get(field).isNull()) return "a new setting";
        String value = parameters.get(field).asText();
        return suffix.isBlank() ? value : value + suffix;
    }

    private static String triggerSummary(RuleExecution execution, String ignoredSceneName) {
        if (execution == null) return "Triggered automatically";
        String eventType = execution.getTriggerEventType();
        if (eventType == null && execution.getRule() != null && execution.getRule().getTriggerType() != null) {
            eventType = execution.getRule().getTriggerType().name();
        }
        if (eventType == null) return "Triggered automatically";
        String type = eventType.toUpperCase(Locale.ROOT);
        if (type.contains("TELEMETRY")) return "Triggered by a device reading";
        if (type.contains("STATE")) return "Triggered by a device change";
        return "Triggered automatically";
    }

    private static String actorLabel(Long currentUserId, Long requestedByUserId) {
        return currentUserId != null && Objects.equals(currentUserId, requestedByUserId) ? "You" : "Household member";
    }

    private static String humanTime(Instant instant) { return instant == null ? "the scheduled time" : HUMAN_TIME.format(instant); }

    private static Long duration(Instant start, Instant end) {
        if (start == null || end == null || end.isBefore(start)) return null;
        return Duration.between(start, end).toMillis();
    }

    private static String safeFailure(String code) {
        if (code == null || code.isBlank()) return null;
        String normalized = code.toUpperCase(Locale.ROOT);
        if (normalized.contains("TIMEOUT")) return "Command timed out.";
        if (normalized.contains("CONTROLLER")) return "Controller unavailable.";
        if (normalized.contains("DEVICE") && normalized.contains("UNAVAILABLE")) return "Device unavailable.";
        if (normalized.contains("SCENE")) return "Scene couldn't complete.";
        if (normalized.contains("RULE")) return "Automation couldn't complete.";
        if (normalized.contains("SCHEDULE")) return "Schedule couldn't complete.";
        return "Activity couldn't complete.";
    }

    private CustomException notFound() { return new CustomException("Activity not found", HttpStatus.NOT_FOUND, "ACTIVITY_NOT_FOUND"); }

    private record Cursor(Instant occurredAt, int rank, long id) { }
    private record SourceKey(ActivityCategory category, long id) { }
    private record SourceCandidate(ActivityCategory category, ActivityOrigin origin, int rank, long id, Instant occurredAt, Object source) { }
    private record ActionCounts(int total, int completed, int failed) { }
}
