package com.casahost.backend.guestaccess.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.guestaccess.entity.AccessAttempt;
import com.casahost.backend.guestaccess.entity.AccessDecision;
import com.casahost.backend.guestaccess.entity.AccessDenialReason;
import com.casahost.backend.guestaccess.entity.AccessPassStatus;
import com.casahost.backend.guestaccess.entity.AccessPass;
import com.casahost.backend.guestaccess.entity.AccessPoint;
import com.casahost.backend.guestaccess.entity.Guest;
import com.casahost.backend.guestaccess.entity.GuestStatus;
import com.casahost.backend.guestaccess.repository.AccessAttemptRepository;
import com.casahost.backend.guestaccess.repository.AccessPassRepository;
import com.casahost.backend.guestaccess.repository.AccessPointRepository;
import com.casahost.backend.guestaccess.repository.GuestRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.properties.repository.PropertyRepository;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Instant;
import java.util.Optional;

/**
 * Server-authoritative G2 authorization.  This service intentionally stops at
 * the business decision; physical delivery belongs to G4.
 */
@Service
public class AccessAuthorizationService {

    private static final int MAX_REQUEST_ID_LENGTH = 128;

    private final AccessAttemptRepository accessAttemptRepository;
    private final AccessPointRepository accessPointRepository;
    private final AccessPassRepository accessPassRepository;
    private final GuestRepository guestRepository;
    private final AccessPassStatusResolver statusResolver;
    private final AccessRequestFingerprint fingerprint;
    private final SecurityAuditService securityAuditService;
    private final PropertyRepository propertyRepository;
    private final UserRepository userRepository;
    private final Clock clock;
    private final TransactionTemplate transactionTemplate;

    public AccessAuthorizationService(AccessAttemptRepository accessAttemptRepository,
                                      AccessPointRepository accessPointRepository,
                                      AccessPassRepository accessPassRepository,
                                      GuestRepository guestRepository,
                                      AccessPassStatusResolver statusResolver,
                                      AccessRequestFingerprint fingerprint,
                                      SecurityAuditService securityAuditService,
                                      PropertyRepository propertyRepository,
                                      UserRepository userRepository,
                                      @Qualifier("scheduleClock") Clock clock,
                                      PlatformTransactionManager transactionManager) {
        this.accessAttemptRepository = accessAttemptRepository;
        this.accessPointRepository = accessPointRepository;
        this.accessPassRepository = accessPassRepository;
        this.guestRepository = guestRepository;
        this.statusResolver = statusResolver;
        this.fingerprint = fingerprint;
        this.securityAuditService = securityAuditService;
        this.propertyRepository = propertyRepository;
        this.userRepository = userRepository;
        this.clock = clock;
        this.transactionTemplate = new TransactionTemplate(transactionManager);
    }

    /**
     * Evaluates and records one logical authorization request.  The outer
     * method deliberately owns race recovery so the losing transaction can be
     * rolled back before the winning attempt is read in a fresh transaction.
     */
    public AccessAuthorizationResult authorize(AuthorizeAccessCommand command) {
        AuthorizeAccessCommand normalized = validateAndNormalize(command);
        String requestFingerprint = fingerprint.sha256(normalized.propertyId(), normalized.accessPointId(),
                normalized.accessPassId());
        try {
            AccessAuthorizationResult result = transactionTemplate.execute(status ->
                    authorizeInTransaction(normalized, requestFingerprint));
            if (result == null) {
                throw new CustomException("Access authorization could not be completed",
                        HttpStatus.INTERNAL_SERVER_ERROR, "ACCESS_AUTHORIZATION_FAILED");
            }
            if (!result.replayed()) {
                recordSecurityAudit(normalized, result.attempt());
            }
            return result;
        } catch (DataIntegrityViolationException race) {
            AccessAttempt winner = transactionTemplate.execute(status ->
                    accessAttemptRepository.findByPropertyIdAndAccessRequestIdForUpdate(
                            normalized.propertyId(), normalized.accessRequestId()).orElse(null));
            if (winner == null) {
                throw race;
            }
            if (!requestFingerprint.equals(winner.getRequestFingerprint())) {
                throw idempotencyConflict();
            }
            return new AccessAuthorizationResult(winner, true);
        }
    }

    private AccessAuthorizationResult authorizeInTransaction(AuthorizeAccessCommand command,
                                                              String requestFingerprint) {
        Optional<AccessAttempt> existing = accessAttemptRepository
                .findByPropertyIdAndAccessRequestIdForUpdate(command.propertyId(), command.accessRequestId());
        if (existing.isPresent()) {
            AccessAttempt attempt = existing.get();
            if (!requestFingerprint.equals(attempt.getRequestFingerprint())) {
                throw idempotencyConflict();
            }
            return new AccessAuthorizationResult(attempt, true);
        }

        AccessPoint point = accessPointRepository
                .findByIdAndPropertyIdForUpdate(command.accessPointId(), command.propertyId())
                .orElseThrow(() -> notFound("Access point not found", "ACCESS_POINT_NOT_FOUND"));
        Instant now = clock.instant();

        if (!point.isActive()) {
            return denied(command, requestFingerprint, null, null,
                    AccessDenialReason.ACCESS_POINT_INACTIVE, now);
        }

        // The first read obtains the Guest id without holding a Pass lock.  We
        // then lock Guest before Pass so Guest archive and authorization have a
        // stable, deadlock-free order for concurrent lifecycle changes.
        AccessPass unlockedPass = accessPassRepository
                .findByIdAndPropertyId(command.accessPassId(), command.propertyId())
                .orElse(null);
        if (unlockedPass == null) {
            return denied(command, requestFingerprint, null, null,
                    AccessDenialReason.ACCESS_PASS_NOT_FOUND, now);
        }

        Guest guest = guestRepository.findByIdAndPropertyIdForUpdate(
                        unlockedPass.getGuestId(), command.propertyId())
                .orElse(null);
        if (guest == null) {
            return denied(command, requestFingerprint, null, null,
                    AccessDenialReason.ACCESS_PASS_NOT_FOUND, now);
        }
        if (guest.getStatus() != GuestStatus.ACTIVE) {
            return denied(command, requestFingerprint, guest.getId(), unlockedPass.getId(),
                    AccessDenialReason.GUEST_ARCHIVED, now);
        }

        AccessPass pass = accessPassRepository
                .findByIdAndPropertyIdForUpdate(command.accessPassId(), command.propertyId())
                .orElse(null);
        if (pass == null) {
            return denied(command, requestFingerprint, null, null,
                    AccessDenialReason.ACCESS_PASS_NOT_FOUND, now);
        }

        AccessPassStatus status = statusResolver.resolve(pass, now);
        AccessDenialReason statusReason = denialReason(status);
        if (statusReason != null) {
            return denied(command, requestFingerprint, guest.getId(), pass.getId(), statusReason, now);
        }
        if (!pass.getAccessPointIds().contains(point.getId())) {
            return denied(command, requestFingerprint, guest.getId(), pass.getId(),
                    AccessDenialReason.ACCESS_POINT_NOT_ALLOWED, now);
        }

        if (pass.getMaxUses() != null) {
            // The Pass row is pessimistically locked before this check.  This
            // increment therefore linearizes the final available use across
            // Spring instances and commits with the attempt below.
            pass.setUsesConsumed(pass.getUsesConsumed() + 1L);
            accessPassRepository.saveAndFlush(pass);
        }

        AccessAttempt attempt = buildAttempt(command, requestFingerprint, guest.getId(), pass.getId(),
                AccessDecision.GRANTED, null, now);
        return new AccessAuthorizationResult(accessAttemptRepository.saveAndFlush(attempt), false);
    }

    private AccessAuthorizationResult denied(AuthorizeAccessCommand command,
                                             String requestFingerprint,
                                             Long guestId,
                                             Long passId,
                                             AccessDenialReason reason,
                                             Instant now) {
        AccessAttempt attempt = buildAttempt(command, requestFingerprint, guestId, passId,
                AccessDecision.DENIED, reason, now);
        return new AccessAuthorizationResult(accessAttemptRepository.saveAndFlush(attempt), false);
    }

    private AccessAttempt buildAttempt(AuthorizeAccessCommand command,
                                       String requestFingerprint,
                                       Long guestId,
                                       Long passId,
                                       AccessDecision decision,
                                       AccessDenialReason denialReason,
                                       Instant attemptedAt) {
        return AccessAttempt.builder()
                .propertyId(command.propertyId())
                .accessPointId(command.accessPointId())
                .guestId(guestId)
                .accessPassId(passId)
                .accessRequestId(command.accessRequestId())
                .requestFingerprint(requestFingerprint)
                .attemptedAt(attemptedAt)
                .decision(decision)
                .denialReason(denialReason)
                .physicalOutcome(com.casahost.backend.guestaccess.entity.PhysicalOutcome.NOT_ATTEMPTED)
                .correlationId(command.correlationId())
                .build();
    }

    private AccessDenialReason denialReason(AccessPassStatus status) {
        return switch (status) {
            case SCHEDULED -> AccessDenialReason.PASS_NOT_YET_ACTIVE;
            case EXPIRED -> AccessDenialReason.PASS_EXPIRED;
            case REVOKED -> AccessDenialReason.PASS_REVOKED;
            case EXHAUSTED -> AccessDenialReason.PASS_EXHAUSTED;
            case ACTIVE -> null;
        };
    }

    private AuthorizeAccessCommand validateAndNormalize(AuthorizeAccessCommand command) {
        if (command == null || command.propertyId() == null || command.accessPointId() == null
                || command.accessPassId() == null) {
            throw invalidRequest();
        }
        String requestId = command.accessRequestId() == null ? null : command.accessRequestId().trim();
        if (requestId == null || requestId.isEmpty() || requestId.length() > MAX_REQUEST_ID_LENGTH) {
            throw invalidRequest();
        }
        String correlationId = command.correlationId();
        if (correlationId != null && correlationId.length() > 100) {
            correlationId = correlationId.substring(0, 100);
        }
        return new AuthorizeAccessCommand(command.propertyId(), command.accessPointId(), command.accessPassId(),
                requestId, correlationId, command.requesterUserId());
    }

    private void recordSecurityAudit(AuthorizeAccessCommand command, AccessAttempt attempt) {
        User user = command.requesterUserId() == null
                ? null : userRepository.findById(command.requesterUserId()).orElse(null);
        Property property = propertyRepository.findById(command.propertyId()).orElse(null);
        String details = "attemptId=" + attempt.getId()
                + ";accessPointId=" + attempt.getAccessPointId()
                + ";accessPassId=" + attempt.getAccessPassId()
                + ";decision=" + attempt.getDecision()
                + (attempt.getDenialReason() == null ? "" : ";denialReason=" + attempt.getDenialReason());
        securityAuditService.recordEvent(
                attempt.getDecision() == AccessDecision.GRANTED
                        ? "ACCESS_AUTHORIZATION_GRANTED" : "ACCESS_AUTHORIZATION_DENIED",
                command.requesterUserId(), user == null ? null : user.getEmail(),
                property == null ? null : property.getTenantId(), null, null,
                command.correlationId(), attempt.getDecision().name(), details);
    }

    private CustomException invalidRequest() {
        return new CustomException("Access authorization request is invalid",
                HttpStatus.BAD_REQUEST, "INVALID_REQUEST");
    }

    private CustomException idempotencyConflict() {
        return new CustomException("The access request ID was already used for a different request",
                HttpStatus.CONFLICT, "IDEMPOTENCY_CONFLICT");
    }

    private CustomException notFound(String message, String code) {
        return new CustomException(message, HttpStatus.NOT_FOUND, code);
    }
}
