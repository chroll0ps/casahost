package com.casahost.backend.guestaccess.service;

import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.guestaccess.dto.AccessAttemptDetailResponse;
import com.casahost.backend.guestaccess.dto.AccessAttemptSummaryResponse;
import com.casahost.backend.guestaccess.dto.AccessPointSummaryResponse;
import com.casahost.backend.guestaccess.dto.GuestSummaryResponse;
import com.casahost.backend.guestaccess.entity.AccessAttempt;
import com.casahost.backend.guestaccess.entity.AccessDecision;
import com.casahost.backend.guestaccess.entity.AccessDenialReason;
import com.casahost.backend.guestaccess.entity.AccessPoint;
import com.casahost.backend.guestaccess.entity.Guest;
import com.casahost.backend.guestaccess.repository.AccessAttemptRepository;
import com.casahost.backend.guestaccess.repository.AccessPointRepository;
import com.casahost.backend.guestaccess.repository.GuestRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Map;
import java.util.HashMap;
import java.util.List;

/** Property-scoped, paginated Owner access-attempt history. */
@Service
@RequiredArgsConstructor
public class OwnerAccessAttemptService {

    private static final int MAX_PAGE_SIZE = 100;

    private final AccessAttemptRepository repository;
    private final GuestAccessOwnerAuthorizationService authorizationService;
    private final GuestRepository guestRepository;
    private final AccessPointRepository accessPointRepository;

    @Transactional(readOnly = true)
    public Page<AccessAttemptSummaryResponse> list(Long userId, Long propertyId,
                                                   AccessDecision decision,
                                                   AccessDenialReason denialReason,
                                                   Long guestId,
                                                   Long accessPointId,
                                                   Instant from,
                                                   Instant to,
                                                   int page,
                                                   int limit) {
        authorizationService.requireManagerProperty(userId, propertyId);
        if (from != null && to != null && from.isAfter(to)) {
            throw invalid("The access-attempt date range is invalid", "INVALID_ACCESS_ATTEMPT_DATE_RANGE");
        }
        int safePage = Math.max(0, page);
        int safeLimit = Math.min(Math.max(1, limit), MAX_PAGE_SIZE);
        Pageable pageable = PageRequest.of(safePage, safeLimit,
                Sort.by(Sort.Direction.DESC, "attemptedAt")
                        .and(Sort.by(Sort.Direction.DESC, "id")));

        Specification<AccessAttempt> specification = (root, query, cb) -> {
            List<jakarta.persistence.criteria.Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("propertyId"), propertyId));
            if (decision != null) predicates.add(cb.equal(root.get("decision"), decision));
            if (denialReason != null) predicates.add(cb.equal(root.get("denialReason"), denialReason));
            if (guestId != null) predicates.add(cb.equal(root.get("guestId"), guestId));
            if (accessPointId != null) predicates.add(cb.equal(root.get("accessPointId"), accessPointId));
            if (from != null) predicates.add(cb.greaterThanOrEqualTo(root.get("attemptedAt"), from));
            if (to != null) predicates.add(cb.lessThanOrEqualTo(root.get("attemptedAt"), to));
            return cb.and(predicates.toArray(jakarta.persistence.criteria.Predicate[]::new));
        };
        Page<AccessAttempt> attempts = repository.findAll(specification, pageable);
        Map<Long, Guest> guests = loadGuests(propertyId, attempts.getContent());
        Map<Long, AccessPoint> points = loadPoints(propertyId, attempts.getContent());
        List<AccessAttemptSummaryResponse> content = attempts.getContent().stream()
                .map(attempt -> toSummary(attempt, guests.get(attempt.getGuestId()), points.get(attempt.getAccessPointId())))
                .toList();
        return new PageImpl<>(content, pageable, attempts.getTotalElements());
    }

    @Transactional(readOnly = true)
    public AccessAttemptDetailResponse get(Long userId, Long propertyId, Long attemptId) {
        authorizationService.requireManagerProperty(userId, propertyId);
        AccessAttempt attempt = repository.findByIdAndPropertyId(attemptId, propertyId)
                .orElseThrow(() -> notFound("Access attempt not found", "ACCESS_ATTEMPT_NOT_FOUND"));
        Guest guest = attempt.getGuestId() == null ? null
                : guestRepository.findByIdAndPropertyId(attempt.getGuestId(), propertyId).orElse(null);
        AccessPoint point = accessPointRepository.findByIdAndPropertyId(attempt.getAccessPointId(), propertyId)
                .orElse(null);
        return toDetail(attempt, guest, point);
    }

    private AccessAttemptSummaryResponse toSummary(AccessAttempt attempt, Guest guest, AccessPoint point) {
        return AccessAttemptSummaryResponse.builder()
                .id(attempt.getId())
                .accessPointId(attempt.getAccessPointId())
                .accessPoint(toPointSummary(point))
                .guestId(attempt.getGuestId())
                .guest(toGuestSummary(guest))
                .accessPassId(attempt.getAccessPassId())
                .attemptedAt(attempt.getAttemptedAt())
                .decision(attempt.getDecision())
                .denialReason(attempt.getDenialReason())
                .physicalOutcome(attempt.getPhysicalOutcome())
                .build();
    }

    private AccessAttemptDetailResponse toDetail(AccessAttempt attempt, Guest guest, AccessPoint point) {
        return AccessAttemptDetailResponse.builder()
                .id(attempt.getId())
                .propertyId(attempt.getPropertyId())
                .accessPointId(attempt.getAccessPointId())
                .accessPoint(toPointSummary(point))
                .guestId(attempt.getGuestId())
                .guest(toGuestSummary(guest))
                .accessPassId(attempt.getAccessPassId())
                .accessRequestId(attempt.getAccessRequestId())
                .attemptedAt(attempt.getAttemptedAt())
                .decision(attempt.getDecision())
                .denialReason(attempt.getDenialReason())
                .physicalOutcome(attempt.getPhysicalOutcome())
                .correlationId(attempt.getCorrelationId())
                .completedAt(attempt.getCompletedAt())
                .createdAt(attempt.getCreatedAt())
                .build();
    }

    private Map<Long, Guest> loadGuests(Long propertyId, Collection<AccessAttempt> attempts) {
        List<Long> ids = attempts.stream().map(AccessAttempt::getGuestId).filter(java.util.Objects::nonNull).distinct().toList();
        if (ids.isEmpty()) return Map.of();
        Map<Long, Guest> result = new HashMap<>();
        guestRepository.findByIdInAndPropertyId(ids, propertyId).forEach(guest -> result.put(guest.getId(), guest));
        return result;
    }

    private Map<Long, AccessPoint> loadPoints(Long propertyId, Collection<AccessAttempt> attempts) {
        List<Long> ids = attempts.stream().map(AccessAttempt::getAccessPointId).filter(java.util.Objects::nonNull).distinct().toList();
        if (ids.isEmpty()) return Map.of();
        Map<Long, AccessPoint> result = new HashMap<>();
        accessPointRepository.findByIdInAndPropertyId(ids, propertyId).forEach(point -> result.put(point.getId(), point));
        return result;
    }

    private GuestSummaryResponse toGuestSummary(Guest guest) {
        if (guest == null) return null;
        return GuestSummaryResponse.builder().id(guest.getId()).propertyId(guest.getPropertyId())
                .displayName(guest.getDisplayName()).email(guest.getEmail()).phone(guest.getPhone())
                .status(guest.getStatus()).createdAt(guest.getCreatedAt()).archivedAt(guest.getArchivedAt()).build();
    }

    private AccessPointSummaryResponse toPointSummary(AccessPoint point) {
        if (point == null) return null;
        return AccessPointSummaryResponse.builder().id(point.getId()).propertyId(point.getPropertyId())
                .roomId(point.getRoomId()).deviceId(point.getDeviceId()).displayName(point.getDisplayName())
                .type(point.getType()).active(point.isActive()).createdAt(point.getCreatedAt())
                .updatedAt(point.getUpdatedAt()).build();
    }

    private CustomException invalid(String message, String code) {
        return new CustomException(message, HttpStatus.BAD_REQUEST, code);
    }

    private CustomException notFound(String message, String code) {
        return new CustomException(message, HttpStatus.NOT_FOUND, code);
    }
}
