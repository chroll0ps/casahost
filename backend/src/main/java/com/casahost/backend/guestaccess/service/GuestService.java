package com.casahost.backend.guestaccess.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.guestaccess.dto.CreateGuestRequest;
import com.casahost.backend.guestaccess.dto.GuestDetailResponse;
import com.casahost.backend.guestaccess.dto.GuestSummaryResponse;
import com.casahost.backend.guestaccess.dto.UpdateGuestRequest;
import com.casahost.backend.guestaccess.entity.Guest;
import com.casahost.backend.guestaccess.entity.GuestStatus;
import com.casahost.backend.guestaccess.repository.AccessPassRepository;
import com.casahost.backend.guestaccess.repository.GuestRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
public class GuestService {

    private final GuestRepository guestRepository;
    private final AccessPassRepository accessPassRepository;
    private final UserRepository userRepository;
    private final GuestAccessOwnerAuthorizationService authorizationService;
    private final SecurityAuditService securityAuditService;
    @Qualifier("scheduleClock")
    private final Clock clock;

    public GuestService(GuestRepository guestRepository,
                        AccessPassRepository accessPassRepository,
                        UserRepository userRepository,
                        GuestAccessOwnerAuthorizationService authorizationService,
                        SecurityAuditService securityAuditService,
                        @Qualifier("scheduleClock") Clock clock) {
        this.guestRepository = guestRepository;
        this.accessPassRepository = accessPassRepository;
        this.userRepository = userRepository;
        this.authorizationService = authorizationService;
        this.securityAuditService = securityAuditService;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<GuestSummaryResponse> list(Long userId, Long propertyId, GuestStatus status, int limit) {
        authorizationService.requireManagerProperty(userId, propertyId);
        PageRequest page = PageRequest.of(0, boundedLimit(limit));
        List<Guest> guests = status == null
                ? guestRepository.findByPropertyIdOrderByCreatedAtDesc(propertyId, page)
                : guestRepository.findByPropertyIdAndStatusOrderByCreatedAtDesc(propertyId, status, page);
        return guests.stream().map(this::toSummary).toList();
    }

    @Transactional(readOnly = true)
    public GuestDetailResponse get(Long userId, Long propertyId, Long guestId) {
        authorizationService.requireManagerProperty(userId, propertyId);
        return toDetail(findGuest(propertyId, guestId));
    }

    @Transactional
    public GuestDetailResponse create(Long userId, Long propertyId, CreateGuestRequest request) {
        Property property = authorizationService.requireManagerProperty(userId, propertyId);
        String displayName = requiredText(request.getDisplayName(), 120, "Guest display name", "INVALID_GUEST_NAME");
        Guest guest = Guest.builder()
                .propertyId(property.getId())
                .displayName(displayName)
                .email(normalizeEmail(request.getEmail()))
                .phone(trimToNull(request.getPhone()))
                .notes(trimToNull(request.getNotes()))
                .status(GuestStatus.ACTIVE)
                .createdByUserId(userId)
                .build();
        Guest saved = guestRepository.saveAndFlush(guest);
        audit("GUEST_CREATED", userId, property, "guestId=" + saved.getId());
        return toDetail(saved);
    }

    @Transactional
    public GuestDetailResponse update(Long userId, Long propertyId, Long guestId, UpdateGuestRequest request) {
        Property property = authorizationService.requireManagerProperty(userId, propertyId);
        Guest guest = findGuest(propertyId, guestId);
        if (guest.getStatus() == GuestStatus.ARCHIVED) {
            throw new CustomException("Archived guests cannot be edited", HttpStatus.CONFLICT, "GUEST_ARCHIVED");
        }
        if (request.getDisplayName() != null) {
            guest.setDisplayName(requiredText(request.getDisplayName(), 120, "Guest display name", "INVALID_GUEST_NAME"));
        }
        if (request.getEmail() != null) {
            guest.setEmail(normalizeEmail(request.getEmail()));
        }
        if (request.getPhone() != null) {
            guest.setPhone(trimToNull(request.getPhone()));
        }
        if (request.getNotes() != null) {
            guest.setNotes(trimToNull(request.getNotes()));
        }
        Guest saved = guestRepository.saveAndFlush(guest);
        audit("GUEST_UPDATED", userId, property, "guestId=" + saved.getId());
        return toDetail(saved);
    }

    @Transactional
    public GuestDetailResponse archive(Long userId, Long propertyId, Long guestId) {
        Property property = authorizationService.requireManagerProperty(userId, propertyId);
        Guest guest = guestRepository.findByIdAndPropertyIdForUpdate(guestId, propertyId)
                .orElseThrow(() -> new CustomException("Guest not found", HttpStatus.NOT_FOUND, "GUEST_NOT_FOUND"));
        if (guest.getStatus() == GuestStatus.ARCHIVED) {
            return toDetail(guest);
        }
        Instant now = clock.instant();
        accessPassRepository.findByPropertyIdAndGuestId(propertyId, guestId).stream()
                .filter(pass -> pass.getRevokedAt() == null
                        && pass.getValidUntil() != null
                        && now.isBefore(pass.getValidUntil()))
                .forEach(pass -> {
                    pass.setRevokedAt(now);
                    pass.setRevokedByUserId(userId);
                    pass.setRevocationReason("GUEST_ARCHIVED");
                });
        guest.setStatus(GuestStatus.ARCHIVED);
        guest.setArchivedAt(now);
        Guest saved = guestRepository.saveAndFlush(guest);
        accessPassRepository.flush();
        audit("GUEST_ARCHIVED", userId, property, "guestId=" + saved.getId() + ";activePassesRevoked=true");
        return toDetail(saved);
    }

    private Guest findGuest(Long propertyId, Long guestId) {
        return guestRepository.findByIdAndPropertyId(guestId, propertyId)
                .orElseThrow(() -> new CustomException("Guest not found", HttpStatus.NOT_FOUND, "GUEST_NOT_FOUND"));
    }

    private GuestSummaryResponse toSummary(Guest guest) {
        return GuestSummaryResponse.builder()
                .id(guest.getId())
                .propertyId(guest.getPropertyId())
                .displayName(guest.getDisplayName())
                .email(guest.getEmail())
                .phone(guest.getPhone())
                .status(guest.getStatus())
                .createdAt(guest.getCreatedAt())
                .archivedAt(guest.getArchivedAt())
                .build();
    }

    private GuestDetailResponse toDetail(Guest guest) {
        return GuestDetailResponse.builder()
                .id(guest.getId())
                .propertyId(guest.getPropertyId())
                .displayName(guest.getDisplayName())
                .email(guest.getEmail())
                .phone(guest.getPhone())
                .notes(guest.getNotes())
                .status(guest.getStatus())
                .createdByUserId(guest.getCreatedByUserId())
                .createdAt(guest.getCreatedAt())
                .updatedAt(guest.getUpdatedAt())
                .archivedAt(guest.getArchivedAt())
                .build();
    }

    private void audit(String type, Long userId, Property property, String details) {
        User user = userRepository.findById(userId).orElse(null);
        securityAuditService.recordEvent(type, userId, user == null ? null : user.getEmail(),
                property.getTenantId(), null, null, UUID.randomUUID().toString(), "SUCCESS", details);
    }

    private String requiredText(String value, int max, String label, String code) {
        String normalized = trimToNull(value);
        if (normalized == null || normalized.length() > max) {
            throw new CustomException(label + " is required and must be at most " + max + " characters",
                    HttpStatus.UNPROCESSABLE_ENTITY, code);
        }
        return normalized;
    }

    private String normalizeEmail(String value) {
        String normalized = trimToNull(value);
        return normalized == null ? null : normalized.toLowerCase(java.util.Locale.ROOT);
    }

    private String trimToNull(String value) {
        if (value == null) return null;
        String normalized = value.trim();
        return normalized.isEmpty() ? null : normalized;
    }

    private int boundedLimit(int limit) {
        return Math.max(1, Math.min(limit <= 0 ? 50 : limit, 200));
    }
}
