package com.casahost.backend.guestaccess.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.guestaccess.config.GuestAccessCredentialProperties;
import com.casahost.backend.guestaccess.entity.AccessCredential;
import com.casahost.backend.guestaccess.entity.AccessCredentialStatus;
import com.casahost.backend.guestaccess.entity.AccessCredentialType;
import com.casahost.backend.guestaccess.repository.AccessCredentialRepository;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

/**
 * Owns the short credential transaction.  It never calls G2 while a
 * credential row lock is held.
 */
@Service
public class AccessCredentialVerificationService {

    static final int MAX_FAILED_ATTEMPTS = 5;
    static final Duration LOCKOUT_DURATION = Duration.ofMinutes(15);

    private final AccessCredentialRepository credentialRepository;
    private final AccessCredentialCryptoService cryptoService;
    private final GuestAccessCredentialProperties properties;
    private final SecurityAuditService securityAuditService;
    @Qualifier("scheduleClock")
    private final Clock clock;
    private final TransactionTemplate transactionTemplate;

    public AccessCredentialVerificationService(AccessCredentialRepository credentialRepository,
                                               AccessCredentialCryptoService cryptoService,
                                               GuestAccessCredentialProperties properties,
                                               SecurityAuditService securityAuditService,
                                               @Qualifier("scheduleClock") Clock clock,
                                               PlatformTransactionManager transactionManager) {
        this.credentialRepository = credentialRepository;
        this.cryptoService = cryptoService;
        this.properties = properties;
        this.securityAuditService = securityAuditService;
        this.clock = clock;
        this.transactionTemplate = new TransactionTemplate(transactionManager);
    }

    public ResolvedAccessCredential verify(PresentCredentialCommand command) {
        validateCommand(command);
        if (command.credentialType() == AccessCredentialType.PIN && !properties.isEnabled()) {
            reject(command, "PIN_DISABLED");
        }

        return command.credentialType() == AccessCredentialType.PIN
                ? verifyPin(command)
                : verifyQr(command);
    }

    private ResolvedAccessCredential verifyPin(PresentCredentialCommand command) {
        AccessCredential candidate = credentialRepository
                .findByPropertyIdAndPublicIdentifierAndType(
                        command.propertyId(), command.publicIdentifier(), AccessCredentialType.PIN)
                .orElse(null);

        boolean matches = cryptoService.matchesPinOrDummy(command.pin(),
                candidate == null ? null : candidate.getPinHash());
        if (candidate == null) {
            reject(command, "UNKNOWN_CREDENTIAL");
        }

        CredentialCheck check = executeCredentialTransaction(() -> {
            AccessCredential locked = credentialRepository.findByPropertyIdAndIdForUpdate(
                    command.propertyId(), candidate.getId()).orElse(null);
            if (locked == null || locked.getType() != AccessCredentialType.PIN
                    || locked.getStatus() != AccessCredentialStatus.ACTIVE) {
                return CredentialCheck.failure(locked != null
                        && locked.getStatus() == AccessCredentialStatus.REVOKED
                        ? "REVOKED_CREDENTIAL" : "PIN_REJECTED");
            }

            Instant now = clock.instant();
            if (locked.isPinLockedAt(now)) {
                return CredentialCheck.failure("PIN_LOCKED");
            }
            if (locked.getLockedUntil() != null && !now.isBefore(locked.getLockedUntil())) {
                locked.markPinVerified();
            }
            if (!matches) {
                locked.recordFailedPinAttempt(now, MAX_FAILED_ATTEMPTS, LOCKOUT_DURATION);
                return CredentialCheck.failure(locked.isPinLockedAt(now)
                        ? "PIN_LOCKED" : "PIN_REJECTED");
            }
            locked.markPinVerified();
            return CredentialCheck.success(new ResolvedAccessCredential(
                    locked.getId(), locked.getType(), locked.getAccessPassId()));
        });

        if (!check.success()) {
            reject(command, check.failureCategory());
        }
        ResolvedAccessCredential result = check.resolved();
        auditResolved(command, result);
        return result;
    }

    private ResolvedAccessCredential verifyQr(PresentCredentialCommand command) {
        final String digest;
        try {
            digest = cryptoService.qrTokenDigest(command.qrToken());
        } catch (IllegalArgumentException ex) {
            throw invalidRequest();
        }
        AccessCredential candidate = credentialRepository
                .findByPropertyIdAndQrTokenHashAndType(
                        command.propertyId(), digest, AccessCredentialType.QR)
                .orElse(null);
        if (candidate == null) {
            reject(command, "UNKNOWN_CREDENTIAL");
        }

        CredentialCheck check = executeCredentialTransaction(() -> {
            AccessCredential locked = credentialRepository.findByPropertyIdAndIdForUpdate(
                    command.propertyId(), candidate.getId()).orElse(null);
            if (locked == null || locked.getType() != AccessCredentialType.QR
                    || locked.getStatus() != AccessCredentialStatus.ACTIVE) {
                return CredentialCheck.failure("REVOKED_CREDENTIAL");
            }
            return CredentialCheck.success(new ResolvedAccessCredential(
                    locked.getId(), locked.getType(), locked.getAccessPassId()));
        });
        if (!check.success()) {
            reject(command, check.failureCategory());
        }
        ResolvedAccessCredential result = check.resolved();
        auditResolved(command, result);
        return result;
    }

    private <T> T executeCredentialTransaction(java.util.function.Supplier<T> work) {
        return transactionTemplate.execute(status -> work.get());
    }

    private void validateCommand(PresentCredentialCommand command) {
        if (command == null || command.propertyId() == null || command.accessPointId() == null
                || command.credentialType() == null || command.accessRequestId() == null
                || command.accessRequestId().isBlank() || command.accessRequestId().length() > 128) {
            throw new com.casahost.backend.common.exception.CustomException(
                    "Credential presentation request is invalid", org.springframework.http.HttpStatus.BAD_REQUEST,
                    "INVALID_REQUEST");
        }
        if (command.credentialType() == AccessCredentialType.PIN) {
            if (isBlank(command.publicIdentifier()) || isBlank(command.pin()) || command.qrToken() != null) {
                throw invalidRequest();
            }
            try {
                cryptoService.normalizePin(command.pin());
            } catch (IllegalArgumentException ex) {
                throw invalidRequest();
            }
        } else if (isBlank(command.qrToken()) || command.pin() != null || command.publicIdentifier() != null) {
            throw invalidRequest();
        }
    }

    private void auditResolved(PresentCredentialCommand command, ResolvedAccessCredential result) {
        securityAuditService.recordEvent("ACCESS_CREDENTIAL_PRESENTATION_RESOLVED",
                command.requesterUserId(), null, null, null, null, command.correlationId(), "SUCCESS",
                "credentialId=" + result.credentialId() + ";credentialType=" + result.type()
                        + ";propertyId=" + command.propertyId());
    }

    private void reject(PresentCredentialCommand command, String category) {
        String event = "PIN_LOCKED".equals(category)
                ? "ACCESS_CREDENTIAL_PRESENTATION_LOCKED"
                : "ACCESS_CREDENTIAL_PRESENTATION_REJECTED";
        securityAuditService.recordEvent(event, command.requesterUserId(), null, null, null, null,
                command.correlationId(), "DENIED", "category=" + category + ";propertyId=" + command.propertyId());
        throw new AccessCredentialPresentationException();
    }

    private com.casahost.backend.common.exception.CustomException invalidRequest() {
        return new com.casahost.backend.common.exception.CustomException(
                "Credential presentation request is invalid", org.springframework.http.HttpStatus.BAD_REQUEST,
                "INVALID_REQUEST");
    }

    private boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    private record CredentialCheck(ResolvedAccessCredential resolved, String failureCategory) {
        static CredentialCheck success(ResolvedAccessCredential resolved) {
            return new CredentialCheck(resolved, null);
        }

        static CredentialCheck failure(String failureCategory) {
            return new CredentialCheck(null, failureCategory);
        }

        boolean success() {
            return resolved != null;
        }
    }
}
