package com.casahost.backend.schedules.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.ml.data.DataEnvironment;
import com.casahost.backend.ml.data.DataEnvironmentProvider;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.entity.PropertyMembership;
import com.casahost.backend.properties.entity.PropertyRole;
import com.casahost.backend.properties.repository.PropertyMembershipRepository;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.scenes.entity.Scene;
import com.casahost.backend.scenes.repository.SceneRepository;
import com.casahost.backend.schedules.dto.CreateScheduleRequest;
import com.casahost.backend.schedules.dto.ScheduleDetailResponse;
import com.casahost.backend.schedules.dto.ScheduleSummaryResponse;
import com.casahost.backend.schedules.dto.UpdateScheduleRequest;
import com.casahost.backend.schedules.entity.Schedule;
import com.casahost.backend.schedules.entity.ScheduleDay;
import com.casahost.backend.schedules.entity.ScheduleRecurrenceType;
import com.casahost.backend.schedules.entity.ScheduleRun;
import com.casahost.backend.schedules.entity.ScheduleRunStatus;
import com.casahost.backend.schedules.repository.ScheduleRepository;
import com.casahost.backend.schedules.repository.ScheduleRunRepository;
import com.casahost.backend.tenants.entity.MembershipStatus;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.ZoneId;
import java.time.DateTimeException;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ScheduleService {

    private final ScheduleRepository scheduleRepository;
    private final ScheduleRunRepository scheduleRunRepository;
    private final SceneRepository sceneRepository;
    private final UserRepository userRepository;
    private final PropertyMembershipRepository propertyMembershipRepository;
    private final OwnerPropertyAccessService ownerPropertyAccessService;
    private final ScheduleRecurrenceCalculator recurrenceCalculator;
    private final ScheduleRealtimeEventService scheduleRealtimeEventService;
    private DataEnvironmentProvider dataEnvironmentProvider;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setDataEnvironmentProvider(DataEnvironmentProvider provider) {
        this.dataEnvironmentProvider = provider;
    }

    @Transactional(readOnly = true)
    public List<ScheduleSummaryResponse> list(Long userId, Long propertyId, Boolean enabled) {
        List<Long> propertyIds = ownerPropertyAccessService.getAuthorizedPropertiesForOwner(userId).stream()
                .map(Property::getId).toList();
        if (propertyId != null) {
            ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        }
        if (propertyIds.isEmpty()) return List.of();
        return scheduleRepository.findVisible(propertyIds, propertyId, enabled).stream()
                .map(this::toSummary)
                .toList();
    }

    @Transactional(readOnly = true)
    public ScheduleDetailResponse get(Long userId, Long scheduleId) {
        Schedule schedule = findVisible(scheduleId);
        ensureViewable(userId, schedule);
        return toDetail(schedule);
    }

    @Transactional
    public ScheduleDetailResponse create(Long userId, CreateScheduleRequest request) {
        validateRequestShape(request);
        Property property = requireManagerProperty(userId, request.getPropertyId());
        Scene scene = resolveSceneForProperty(request.getSceneId(), property);
        User actor = userRepository.findById(userId)
                .orElseThrow(() -> new CustomException("Authenticated owner was not found", HttpStatus.UNAUTHORIZED,
                        "USER_NOT_FOUND"));

        RecurrenceInput recurrence = validateRecurrence(request.getRecurrenceType(), request.getLocalTime(),
                request.getStartDate(), request.getEndDate(), request.getDaysOfWeek(), request.getTimezone());
        Instant reference = Instant.now();
        Instant firstOccurrence = recurrenceCalculator.nextOccurrence(recurrence.type(), recurrence.localTime(),
                recurrence.startDate(), recurrence.endDate(), recurrence.days(), recurrence.zone(), reference);
        if (recurrence.type() == ScheduleRecurrenceType.ONCE && firstOccurrence == null) {
            throw invalid("One-time schedules must be in the future", "SCHEDULE_ONCE_IN_PAST");
        }

        Schedule schedule = Schedule.builder()
                .property(property)
                .scene(scene)
                .name(request.getName().trim())
                .description(trimToNull(request.getDescription()))
                .iconKey(trimToNull(request.getIconKey()))
                .enabled(!Boolean.FALSE.equals(request.getEnabled()))
                .timezone(recurrence.zone().getId())
                .recurrenceType(recurrence.type())
                .localTime(recurrence.localTime())
                .startDate(recurrence.startDate())
                .endDate(recurrence.endDate())
                .nextRunAt(Boolean.FALSE.equals(request.getEnabled()) ? null : firstOccurrence)
                .createdByUser(actor)
                .build();
        schedule.replaceDays(toDays(schedule, recurrence.days()));
        Schedule saved = scheduleRepository.saveAndFlush(schedule);
        scheduleRealtimeEventService.emitScheduleAfterCommit(saved);
        return toDetail(saved);
    }

    @Transactional
    public ScheduleDetailResponse update(Long userId, Long scheduleId, UpdateScheduleRequest request) {
        validateRequestShape(request);
        Schedule schedule = findVisible(scheduleId);
        Property property = requireManagerProperty(userId, schedule.getProperty().getId());
        if (!Objects.equals(schedule.getVersion(), request.getVersion())) {
            throw conflict("Schedule was changed by another request", "SCHEDULE_VERSION_CONFLICT");
        }

        // A schedule is permanently owned by the property under which it was
        // created.  Do not permit an update request to migrate it to another
        // property, even when the caller manages both properties.  This also
        // keeps the linked Scene's property boundary stable for the lifetime
        // of the schedule.
        if (!Objects.equals(schedule.getProperty().getId(), request.getPropertyId())) {
            throw conflict("A schedule cannot be moved to another property", "SCHEDULE_PROPERTY_IMMUTABLE");
        }

        Scene scene = resolveSceneForProperty(request.getSceneId(), property);
        RecurrenceInput recurrence = validateRecurrence(request.getRecurrenceType(), request.getLocalTime(),
                request.getStartDate(), request.getEndDate(), request.getDaysOfWeek(), request.getTimezone());
        Instant reference = Instant.now();
        Instant firstOccurrence = recurrenceCalculator.nextOccurrence(recurrence.type(), recurrence.localTime(),
                recurrence.startDate(), recurrence.endDate(), recurrence.days(), recurrence.zone(), reference);
        // Pausing is always allowed, including after a one-time occurrence has
        // passed. Re-enabling still requires the existing future-occurrence
        // validation so an expired one-time schedule cannot be resumed.
        if (Boolean.TRUE.equals(request.getEnabled())
                && recurrence.type() == ScheduleRecurrenceType.ONCE && firstOccurrence == null) {
            throw invalid("One-time schedules must be in the future", "SCHEDULE_ONCE_IN_PAST");
        }

        schedule.setProperty(property);
        schedule.setScene(scene);
        schedule.setName(request.getName().trim());
        schedule.setDescription(trimToNull(request.getDescription()));
        schedule.setIconKey(trimToNull(request.getIconKey()));
        schedule.setEnabled(!Boolean.FALSE.equals(request.getEnabled()));
        schedule.setTimezone(recurrence.zone().getId());
        schedule.setRecurrenceType(recurrence.type());
        schedule.setLocalTime(recurrence.localTime());
        schedule.setStartDate(recurrence.startDate());
        schedule.setEndDate(recurrence.endDate());
        schedule.setNextRunAt(Boolean.FALSE.equals(request.getEnabled()) ? null : firstOccurrence);
        schedule.replaceDays(toDays(schedule, recurrence.days()));
        try {
            Schedule saved = scheduleRepository.saveAndFlush(schedule);
            scheduleRealtimeEventService.emitScheduleAfterCommit(saved);
            return toDetail(saved);
        } catch (OptimisticLockingFailureException ex) {
            throw conflict("Schedule was changed by another request", "SCHEDULE_VERSION_CONFLICT");
        }
    }

    @Transactional
    public void archive(Long userId, Long scheduleId) {
        Schedule schedule = findVisible(scheduleId);
        requireManagerProperty(userId, schedule.getProperty().getId());
        schedule.setEnabled(false);
        schedule.setNextRunAt(null);
        schedule.setDeletedAt(Instant.now());
        try {
            scheduleRepository.saveAndFlush(schedule);
            scheduleRealtimeEventService.emitScheduleAfterCommit(schedule);
        } catch (OptimisticLockingFailureException ex) {
            throw conflict("Schedule was changed by another request", "SCHEDULE_VERSION_CONFLICT");
        }
    }

    @Transactional
    public ScheduleDetailResponse skipNextOccurrence(Long userId, Long scheduleId) {
        Schedule schedule = findVisible(scheduleId);
        requireManagerProperty(userId, schedule.getProperty().getId());
        if (schedule.getNextRunAt() == null) {
            return toDetail(schedule);
        }
        Instant currentNext = schedule.getNextRunAt();
        ScheduleRun run = scheduleRunRepository.findByScheduleIdAndPlannedAt(scheduleId, currentNext)
                .orElse(null);
        if (run == null) {
            run = ScheduleRun.builder()
                    .schedule(schedule)
                    .property(schedule.getProperty())
                    .plannedAt(currentNext)
                    .claimedAt(Instant.now())
                    .claimOwner("OWNER_SKIP")
                    .status(ScheduleRunStatus.SKIPPED)
                    .failureCode("SKIPPED_BY_OWNER")
                    .failureMessage("Skipped by owner from notification")
                    .idempotencyKey(scheduleId + ":" + currentNext.toEpochMilli())
                    .dataEnvironment(dataEnvironment())
                    .build();
            scheduleRunRepository.saveAndFlush(run);
        } else if (run.getStatus() == ScheduleRunStatus.CLAIMED) {
            run.setStatus(ScheduleRunStatus.SKIPPED);
            run.setFailureCode("SKIPPED_BY_OWNER");
            run.setFailureMessage("Skipped by owner from notification");
            scheduleRunRepository.saveAndFlush(run);
        }

        RecurrenceInput recurrence = validateRecurrence(schedule.getRecurrenceType(), schedule.getLocalTime(),
                schedule.getStartDate(), schedule.getEndDate(),
                schedule.getDays().stream().map(ScheduleDay::getDayOfWeek).collect(Collectors.toList()),
                schedule.getTimezone());
        Instant after = currentNext.plusSeconds(1);
        Instant next = recurrenceCalculator.nextOccurrence(recurrence.type(), recurrence.localTime(),
                recurrence.startDate(), recurrence.endDate(), recurrence.days(), recurrence.zone(), after);
        schedule.setNextRunAt(next);
        try {
            Schedule saved = scheduleRepository.saveAndFlush(schedule);
            scheduleRealtimeEventService.emitScheduleAfterCommit(saved);
            return toDetail(saved);
        } catch (OptimisticLockingFailureException ex) {
            throw conflict("Schedule was changed by another request", "SCHEDULE_VERSION_CONFLICT");
        }
    }

    private Schedule findVisible(Long scheduleId) {
        return scheduleRepository.findVisibleById(scheduleId)
                .orElseThrow(() -> notFound("Schedule not found", "SCHEDULE_NOT_FOUND"));
    }

    private void ensureViewable(Long userId, Schedule schedule) {
        try {
            ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, schedule.getProperty().getId());
        } catch (CustomException ex) {
            if (ex.getStatus() == HttpStatus.NOT_FOUND) {
                throw notFound("Schedule not found", "SCHEDULE_NOT_FOUND");
            }
            throw ex;
        }
    }

    private Property requireManagerProperty(Long userId, Long propertyId) {
        Property property = ownerPropertyAccessService.getAuthorizedPropertyForOwner(userId, propertyId);
        PropertyMembership membership = propertyMembershipRepository
                .findByUserIdAndPropertyIdAndStatus(userId, String.valueOf(propertyId), MembershipStatus.ACTIVE)
                .orElseThrow(() -> new CustomException("Schedule management is not permitted for this property",
                        HttpStatus.FORBIDDEN, "SCHEDULE_MANAGEMENT_FORBIDDEN"));
        if (membership.getRole() != PropertyRole.OWNER_PRIMARY) {
            throw new CustomException("Schedule management is not permitted for this property", HttpStatus.FORBIDDEN,
                    "SCHEDULE_MANAGEMENT_FORBIDDEN");
        }
        return property;
    }

    private Scene resolveSceneForProperty(Long sceneId, Property property) {
        Scene scene = sceneRepository.findActiveById(sceneId)
                .orElseThrow(() -> notFound("Scene not found", "SCENE_NOT_FOUND"));
        if (!scene.isActive() || scene.getDeletedAt() != null || scene.getProperty() == null
                || !Objects.equals(scene.getProperty().getId(), property.getId())) {
            // Hide inactive, archived, foreign, and cross-tenant scene existence.
            throw notFound("Scene not found", "SCENE_NOT_FOUND");
        }
        return scene;
    }

    private RecurrenceInput validateRecurrence(ScheduleRecurrenceType type,
                                               java.time.LocalTime localTime,
                                               java.time.LocalDate startDate,
                                               java.time.LocalDate endDate,
                                               List<DayOfWeek> requestedDays,
                                               String timezone) {
        if (type == null || localTime == null || startDate == null || timezone == null || timezone.isBlank()) {
            throw invalid("Schedule recurrence configuration is incomplete", "INVALID_SCHEDULE_RECURRENCE");
        }
        ZoneId zone;
        try {
            zone = ZoneId.of(timezone.trim());
        } catch (DateTimeException ex) {
            throw invalid("Timezone must be a valid IANA Zone ID", "INVALID_SCHEDULE_TIMEZONE");
        }

        List<DayOfWeek> days = requestedDays == null ? List.of() : requestedDays;
        Set<DayOfWeek> uniqueDays = EnumSet.noneOf(DayOfWeek.class);
        for (DayOfWeek day : days) {
            if (day == null || !uniqueDays.add(day)) {
                throw invalid("Schedule days must be valid and unique", "INVALID_SCHEDULE_DAYS");
            }
        }
        try {
            recurrenceCalculator.validate(type, localTime, startDate, endDate, uniqueDays, zone, null);
        } catch (IllegalArgumentException ex) {
            throw invalid(ex.getMessage(), recurrenceErrorCode(ex.getMessage()));
        }
        return new RecurrenceInput(type, localTime, startDate, endDate, uniqueDays, zone);
    }

    private String recurrenceErrorCode(String message) {
        if (message != null && message.contains("End date")) return "INVALID_SCHEDULE_DATE_RANGE";
        if (message != null && message.contains("Custom days")) return "INVALID_SCHEDULE_DAYS";
        return "INVALID_SCHEDULE_RECURRENCE";
    }

    private List<ScheduleDay> toDays(Schedule schedule, Set<DayOfWeek> days) {
        return days.stream().sorted(Comparator.comparingInt(DayOfWeek::getValue))
                .map(day -> ScheduleDay.builder().schedule(schedule).dayOfWeek(day).build())
                .toList();
    }

    private ScheduleSummaryResponse toSummary(Schedule schedule) {
        return ScheduleSummaryResponse.builder()
                .id(schedule.getId())
                .propertyId(schedule.getProperty().getId())
                .propertyName(schedule.getProperty().getName())
                .sceneId(schedule.getScene().getId())
                .sceneName(schedule.getScene().getName())
                .sceneIconKey(schedule.getScene().getIconKey())
                .sceneActionCount(schedule.getScene().getActions().size())
                .name(schedule.getName())
                .description(schedule.getDescription())
                .iconKey(schedule.getIconKey())
                .enabled(schedule.isEnabled())
                .timezone(schedule.getTimezone())
                .recurrenceType(schedule.getRecurrenceType())
                .localTime(schedule.getLocalTime())
                .startDate(schedule.getStartDate())
                .endDate(schedule.getEndDate())
                .daysOfWeek(schedule.getDays().stream().map(ScheduleDay::getDayOfWeek)
                        .sorted(Comparator.comparingInt(DayOfWeek::getValue)).toList())
                .nextRunAt(schedule.getNextRunAt())
                .lastRunAt(schedule.getLastRunAt())
                .version(schedule.getVersion())
                .createdAt(schedule.getCreatedAt())
                .updatedAt(schedule.getUpdatedAt())
                .build();
    }

    private ScheduleDetailResponse toDetail(Schedule schedule) {
        ScheduleSummaryResponse summary = toSummary(schedule);
        return ScheduleDetailResponse.builder()
                .id(summary.getId())
                .propertyId(summary.getPropertyId())
                .propertyName(summary.getPropertyName())
                .sceneId(summary.getSceneId())
                .sceneName(summary.getSceneName())
                .sceneIconKey(summary.getSceneIconKey())
                .sceneActionCount(summary.getSceneActionCount())
                .name(summary.getName())
                .description(summary.getDescription())
                .iconKey(summary.getIconKey())
                .enabled(summary.isEnabled())
                .timezone(summary.getTimezone())
                .recurrenceType(summary.getRecurrenceType())
                .localTime(summary.getLocalTime())
                .startDate(summary.getStartDate())
                .endDate(summary.getEndDate())
                .daysOfWeek(summary.getDaysOfWeek())
                .nextRunAt(summary.getNextRunAt())
                .lastRunAt(summary.getLastRunAt())
                .version(summary.getVersion())
                .createdAt(summary.getCreatedAt())
                .updatedAt(summary.getUpdatedAt())
                .build();
    }

    private void validateRequestShape(CreateScheduleRequest request) {
        if (request == null || request.getName() == null || request.getName().isBlank()) {
            throw invalid("Schedule name is required", "INVALID_SCHEDULE_NAME");
        }
    }

    private String trimToNull(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private DataEnvironment dataEnvironment() {
        return dataEnvironmentProvider == null ? DataEnvironment.UNKNOWN : dataEnvironmentProvider.current();
    }

    private CustomException invalid(String message, String code) {
        return new CustomException(message == null ? "Invalid schedule recurrence" : message,
                HttpStatus.UNPROCESSABLE_ENTITY, code);
    }

    private CustomException notFound(String message, String code) {
        return new CustomException(message, HttpStatus.NOT_FOUND, code);
    }

    private CustomException conflict(String message, String code) {
        return new CustomException(message, HttpStatus.CONFLICT, code);
    }

    private record RecurrenceInput(ScheduleRecurrenceType type,
                                   java.time.LocalTime localTime,
                                   java.time.LocalDate startDate,
                                   java.time.LocalDate endDate,
                                   Set<DayOfWeek> days,
                                   ZoneId zone) {
    }
}
