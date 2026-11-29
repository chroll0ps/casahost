package com.casahost.backend.guestaccess.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.guestaccess.dto.AccessPassDetailResponse;
import com.casahost.backend.guestaccess.dto.AccessPassSummaryResponse;
import com.casahost.backend.guestaccess.dto.AccessPointSummaryResponse;
import com.casahost.backend.guestaccess.dto.CreateAccessPassRequest;
import com.casahost.backend.guestaccess.dto.GuestSummaryResponse;
import com.casahost.backend.guestaccess.dto.RevokeAccessPassRequest;
import com.casahost.backend.guestaccess.dto.UpdateAccessPassRequest;
import com.casahost.backend.guestaccess.entity.AccessPass;
import com.casahost.backend.guestaccess.entity.AccessPoint;
import com.casahost.backend.guestaccess.entity.Guest;
import com.casahost.backend.guestaccess.entity.GuestStatus;
import com.casahost.backend.guestaccess.repository.AccessPassRepository;
import com.casahost.backend.guestaccess.repository.AccessPointRepository;
import com.casahost.backend.guestaccess.repository.GuestRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class AccessPassService {

    private final AccessPassRepository accessPassRepository;
    private final AccessPointRepository accessPointRepository;
    private final GuestRepository guestRepository;
    private final UserRepository userRepository;
    private final GuestAccessOwnerAuthorizationService authorizationService;
    private final AccessPassStatusResolver statusResolver;
    private final SecurityAuditService securityAuditService;
    private final Clock clock;

    public AccessPassService(AccessPassRepository accessPassRepository,
                             AccessPointRepository accessPointRepository,
                             GuestRepository guestRepository,
                             UserRepository userRepository,
                             GuestAccessOwnerAuthorizationService authorizationService,
                             AccessPassStatusResolver statusResolver,
                             SecurityAuditService securityAuditService,
                             @Qualifier("scheduleClock") Clock clock) {
        this.accessPassRepository = accessPassRepository;
        this.accessPointRepository = accessPointRepository;
        this.guestRepository = guestRepository;
        this.userRepository = userRepository;
        this.authorizationService = authorizationService;
        this.statusResolver = statusResolver;
        this.securityAuditService = securityAuditService;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<AccessPassSummaryResponse> list(Long userId, Long propertyId, int limit) {
        authorizationService.requireManagerProperty(userId, propertyId);
        List<AccessPass> passes = accessPassRepository.findByPropertyIdOrderByCreatedAtDesc(propertyId,
                PageRequest.of(0, boundedLimit(limit)));
        Map<Long, Guest> guests = guestRepository.findByIdInAndPropertyId(
                        passes.stream().map(AccessPass::getGuestId).collect(Collectors.toSet()), propertyId)
                .stream().collect(Collectors.toMap(Guest::getId, Function.identity()));
        Instant now = clock.instant();
        return passes.stream().map(pass -> toSummary(pass, guests.get(pass.getGuestId()), now)).toList();
    }

    @Transactional(readOnly = true)
    public AccessPassDetailResponse get(Long userId, Long propertyId, Long passId) {
        authorizationService.requireManagerProperty(userId, propertyId);
        AccessPass pass = findPass(propertyId, passId);
        Guest guest = guestRepository.findByIdAndPropertyId(pass.getGuestId(), propertyId)
                .orElseThrow(() -> new CustomException("Guest not found", HttpStatus.NOT_FOUND, "GUEST_NOT_FOUND"));
        return toDetail(pass, guest, clock.instant());
    }

    @Transactional
    public AccessPassDetailResponse create(Long userId, Long propertyId, CreateAccessPassRequest request) {
        Property property = authorizationService.requireManagerProperty(userId, propertyId);
        Guest guest = guestRepository.findByIdAndPropertyId(request.getGuestId(), propertyId)
                .orElseThrow(() -> new CustomException("Guest not found", HttpStatus.UNPROCESSABLE_ENTITY, "GUEST_NOT_FOUND"));
        if (guest.getStatus() != GuestStatus.ACTIVE) {
            throw new CustomException("Access passes cannot be created for archived guests", HttpStatus.CONFLICT, "GUEST_ARCHIVED");
        }
        validateValidity(request.getValidFrom(), request.getValidUntil());
        if (request.getMaxUses() != null && request.getMaxUses() < 1) {
            throw invalid("maxUses must be at least 1", "INVALID_ACCESS_PASS_MAX_USES");
        }
        Set<Long> scope = validateScope(propertyId, request.getAccessPointIds());
        AccessPass pass = AccessPass.builder()
                .propertyId(propertyId)
                .guestId(guest.getId())
                .validFrom(request.getValidFrom())
                .validUntil(request.getValidUntil())
                .maxUses(request.getMaxUses())
                .usesConsumed(0L)
                .createdByUserId(userId)
                .accessPointIds(scope)
                .build();
        AccessPass saved = accessPassRepository.saveAndFlush(pass);
        audit("ACCESS_PASS_CREATED", userId, property, "accessPassId=" + saved.getId());
        return toDetail(saved, guest, clock.instant());
    }

    @Transactional
    public AccessPassDetailResponse update(Long userId, Long propertyId, Long passId, UpdateAccessPassRequest request) {
        Property property = authorizationService.requireManagerProperty(userId, propertyId);
        AccessPass pass = findPass(propertyId, passId);
        if (pass.getRevokedAt() != null) {
            throw new CustomException("Revoked access passes cannot be edited", HttpStatus.CONFLICT, "ACCESS_PASS_REVOKED");
        }
        validateValidity(request.getValidFrom(), request.getValidUntil());
        if (request.getMaxUses() != null && request.getMaxUses() < 1) {
            throw invalid("maxUses must be at least 1", "INVALID_ACCESS_PASS_MAX_USES");
        }
        Set<Long> scope = validateScope(propertyId, request.getAccessPointIds());
        pass.setValidFrom(request.getValidFrom());
        pass.setValidUntil(request.getValidUntil());
        pass.setMaxUses(request.getMaxUses());
        pass.setAccessPointIds(scope);
        AccessPass saved = accessPassRepository.saveAndFlush(pass);
        Guest guest = guestRepository.findByIdAndPropertyId(saved.getGuestId(), propertyId).orElseThrow();
        audit("ACCESS_PASS_UPDATED", userId, property, "accessPassId=" + saved.getId());
        return toDetail(saved, guest, clock.instant());
    }

    @Transactional
    public AccessPassDetailResponse revoke(Long userId, Long propertyId, Long passId, RevokeAccessPassRequest request) {
        Property property = authorizationService.requireManagerProperty(userId, propertyId);
        AccessPass pass = findPass(propertyId, passId);
        if (pass.getRevokedAt() == null) {
            pass.setRevokedAt(clock.instant());
            pass.setRevokedByUserId(userId);
            pass.setRevocationReason(trimToNull(request == null ? null : request.getReason()));
            accessPassRepository.saveAndFlush(pass);
            audit("ACCESS_PASS_REVOKED", userId, property, "accessPassId=" + pass.getId());
        }
        Guest guest = guestRepository.findByIdAndPropertyId(pass.getGuestId(), propertyId).orElseThrow();
        return toDetail(pass, guest, clock.instant());
    }

    private Set<Long> validateScope(Long propertyId, Collection<Long> requestedIds) {
        if (requestedIds == null || requestedIds.isEmpty()) {
            throw invalid("An access pass must grant at least one access point", "ACCESS_PASS_SCOPE_REQUIRED");
        }
        Set<Long> uniqueIds = new LinkedHashSet<>(requestedIds);
        if (uniqueIds.size() != requestedIds.size()) {
            throw invalid("Access point scope contains duplicate IDs", "DUPLICATE_ACCESS_PASS_SCOPE");
        }
        List<AccessPoint> points = accessPointRepository.findByIdInAndPropertyId(uniqueIds, propertyId);
        if (points.size() != uniqueIds.size()) {
            throw invalid("One or more access points do not belong to this property", "ACCESS_PASS_SCOPE_PROPERTY_MISMATCH");
        }
        if (points.stream().anyMatch(point -> !point.isActive())) {
            throw invalid("Inactive access points cannot be added to an access pass", "ACCESS_PASS_SCOPE_POINT_INACTIVE");
        }
        return uniqueIds;
    }

    private void validateValidity(Instant validFrom, Instant validUntil) {
        if (validFrom == null || validUntil == null || !validUntil.isAfter(validFrom)) {
            throw invalid("validUntil must be strictly after validFrom", "INVALID_ACCESS_PASS_VALIDITY");
        }
    }

    private AccessPass findPass(Long propertyId, Long passId) {
        return accessPassRepository.findByIdAndPropertyId(passId, propertyId)
                .orElseThrow(() -> new CustomException("Access pass not found", HttpStatus.NOT_FOUND, "ACCESS_PASS_NOT_FOUND"));
    }

    private AccessPassSummaryResponse toSummary(AccessPass pass, Guest guest, Instant now) {
        return AccessPassSummaryResponse.builder()
                .id(pass.getId()).propertyId(pass.getPropertyId()).guest(toGuestSummary(guest))
                .validFrom(pass.getValidFrom()).validUntil(pass.getValidUntil()).maxUses(pass.getMaxUses())
                .usesConsumed(pass.getUsesConsumed()).effectiveStatus(statusResolver.resolve(pass, now))
                .accessPointCount(pass.getAccessPointIds().size()).revokedAt(pass.getRevokedAt())
                .createdAt(pass.getCreatedAt()).updatedAt(pass.getUpdatedAt()).build();
    }

    private AccessPassDetailResponse toDetail(AccessPass pass, Guest guest, Instant now) {
        Map<Long, AccessPoint> points = accessPointRepository
                .findByIdInAndPropertyId(pass.getAccessPointIds(), pass.getPropertyId()).stream()
                .collect(Collectors.toMap(AccessPoint::getId, Function.identity()));
        List<AccessPointSummaryResponse> pointResponses = pass.getAccessPointIds().stream()
                .map(points::get).filter(Objects::nonNull).map(this::toPointSummary).toList();
        return AccessPassDetailResponse.builder()
                .id(pass.getId()).propertyId(pass.getPropertyId()).guest(toGuestSummary(guest))
                .validFrom(pass.getValidFrom()).validUntil(pass.getValidUntil()).maxUses(pass.getMaxUses())
                .usesConsumed(pass.getUsesConsumed()).effectiveStatus(statusResolver.resolve(pass, now))
                .accessPoints(pointResponses).revokedAt(pass.getRevokedAt()).revokedByUserId(pass.getRevokedByUserId())
                .revocationReason(pass.getRevocationReason()).createdByUserId(pass.getCreatedByUserId())
                .version(pass.getVersion()).createdAt(pass.getCreatedAt()).updatedAt(pass.getUpdatedAt()).build();
    }

    private GuestSummaryResponse toGuestSummary(Guest guest) {
        if (guest == null) return null;
        return GuestSummaryResponse.builder().id(guest.getId()).propertyId(guest.getPropertyId())
                .displayName(guest.getDisplayName()).email(guest.getEmail()).phone(guest.getPhone())
                .status(guest.getStatus()).createdAt(guest.getCreatedAt()).archivedAt(guest.getArchivedAt()).build();
    }

    private AccessPointSummaryResponse toPointSummary(AccessPoint point) {
        return AccessPointSummaryResponse.builder().id(point.getId()).propertyId(point.getPropertyId())
                .roomId(point.getRoomId()).deviceId(point.getDeviceId()).displayName(point.getDisplayName())
                .type(point.getType()).active(point.isActive()).createdAt(point.getCreatedAt()).updatedAt(point.getUpdatedAt()).build();
    }

    private void audit(String type, Long userId, Property property, String details) {
        User user = userRepository.findById(userId).orElse(null);
        securityAuditService.recordEvent(type, userId, user == null ? null : user.getEmail(), property.getTenantId(),
                null, null, UUID.randomUUID().toString(), "SUCCESS", details);
    }

    private CustomException invalid(String message, String code) {
        return new CustomException(message, HttpStatus.UNPROCESSABLE_ENTITY, code);
    }

    private String trimToNull(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private int boundedLimit(int limit) {
        return Math.max(1, Math.min(limit <= 0 ? 50 : limit, 200));
    }
}
