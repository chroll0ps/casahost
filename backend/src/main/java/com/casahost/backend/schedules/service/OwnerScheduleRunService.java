package com.casahost.backend.schedules.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.service.OwnerPropertyAccessService;
import com.casahost.backend.schedules.dto.ScheduleRunResponse;
import com.casahost.backend.schedules.entity.ScheduleRun;
import com.casahost.backend.schedules.entity.ScheduleRunStatus;
import com.casahost.backend.schedules.repository.ScheduleRunRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Locale;

/** Read-only, property-authorized access to durable scheduler history. */
@Service
@RequiredArgsConstructor
public class OwnerScheduleRunService {

    private final ScheduleRunRepository scheduleRunRepository;
    private final OwnerPropertyAccessService ownerPropertyAccessService;

    @Transactional(readOnly = true)
    public Page<ScheduleRunResponse> list(Long userId, Long propertyId, Long scheduleId, String status,
                                          Instant from, Instant to, int page, int limit) {
        List<Long> propertyIds = ownerPropertyAccessService.getAuthorizedPropertiesForOwner(userId).stream()
                .map(Property::getId)
                .toList();
        int safePage = Math.max(0, page);
        int safeLimit = Math.min(Math.max(1, limit), 100);
        Pageable pageable = PageRequest.of(safePage, safeLimit,
                Sort.by(Sort.Direction.DESC, "plannedAt").and(Sort.by(Sort.Direction.DESC, "id")));

        if (propertyIds.isEmpty() || (propertyId != null && !propertyIds.contains(propertyId))) {
            return Page.empty(pageable);
        }
        if (from != null && to != null && from.isAfter(to)) {
            throw invalid("The date range is invalid", "INVALID_SCHEDULE_RUN_DATE_RANGE");
        }

        ScheduleRunStatus normalizedStatus = parseStatus(status);
        Specification<ScheduleRun> specification = (root, query, criteriaBuilder) -> {
            var predicates = new java.util.ArrayList<jakarta.persistence.criteria.Predicate>();
            predicates.add(root.get("property").get("id").in(propertyIds));
            if (propertyId != null) predicates.add(criteriaBuilder.equal(root.get("property").get("id"), propertyId));
            if (scheduleId != null) predicates.add(criteriaBuilder.equal(root.get("schedule").get("id"), scheduleId));
            if (normalizedStatus != null) predicates.add(criteriaBuilder.equal(root.get("status"), normalizedStatus));
            if (from != null) predicates.add(criteriaBuilder.greaterThanOrEqualTo(root.get("plannedAt"), from));
            if (to != null) predicates.add(criteriaBuilder.lessThanOrEqualTo(root.get("plannedAt"), to));
            return criteriaBuilder.and(predicates.toArray(jakarta.persistence.criteria.Predicate[]::new));
        };
        return scheduleRunRepository.findAll(specification, pageable).map(this::toResponse);
    }

    @Transactional(readOnly = true)
    public ScheduleRunResponse get(Long userId, Long id) {
        ScheduleRun run = scheduleRunRepository.findForOwner(id).orElseThrow(
                () -> notFound("Schedule run not found", "SCHEDULE_RUN_NOT_FOUND"));
        boolean authorized = ownerPropertyAccessService.getAuthorizedPropertiesForOwner(userId).stream()
                .map(Property::getId)
                .anyMatch(run.getProperty().getId()::equals);
        if (!authorized) throw notFound("Schedule run not found", "SCHEDULE_RUN_NOT_FOUND");
        return toResponse(run);
    }

    private ScheduleRunStatus parseStatus(String status) {
        if (status == null || status.isBlank()) return null;
        try {
            return ScheduleRunStatus.valueOf(status.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw invalid("Unsupported schedule run status", "INVALID_SCHEDULE_RUN_STATUS");
        }
    }

    private ScheduleRunResponse toResponse(ScheduleRun run) {
        String code = run.getFailureCode();
        return ScheduleRunResponse.builder()
                .id(run.getId())
                .scheduleId(run.getSchedule().getId())
                .scheduleName(run.getSchedule().getName())
                .propertyId(run.getProperty().getId())
                .propertyName(run.getProperty().getName())
                .plannedAt(run.getPlannedAt())
                .claimedAt(run.getClaimedAt())
                .startedAt(run.getStartedAt())
                .completedAt(run.getCompletedAt())
                .status(run.getStatus())
                .sceneExecutionId(run.getSceneExecution() == null ? null : run.getSceneExecution().getId())
                .failureCode(code)
                .failureMessage(safeFailureMessage(code, run.getFailureMessage()))
                .createdAt(run.getCreatedAt())
                .updatedAt(run.getUpdatedAt())
                .build();
    }

    private String safeFailureMessage(String code, String ignoredMessage) {
        if (code == null && ignoredMessage == null) return null;
        if ("MISFIRE_GRACE_EXCEEDED".equals(code)) return "The scheduled time was missed.";
        if ("CONTROLLER_NOT_READY".equals(code)) return "The controller was not ready.";
        if ("SCHEDULE_DISABLED".equals(code) || "SCHEDULE_CHANGED".equals(code)) {
            return "The schedule changed before it could run.";
        }
        if (code != null && code.startsWith("SCENE_EXECUTION")) {
            return "The scheduled scene could not be completed.";
        }
        return "The scheduled action could not be completed.";
    }

    private CustomException invalid(String message, String code) {
        return new CustomException(message, HttpStatus.BAD_REQUEST, code);
    }

    private CustomException notFound(String message, String code) {
        return new CustomException(message, HttpStatus.NOT_FOUND, code);
    }
}
