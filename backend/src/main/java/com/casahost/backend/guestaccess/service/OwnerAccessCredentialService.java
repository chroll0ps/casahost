package com.casahost.backend.guestaccess.service;

import com.casahost.backend.common.audit.SecurityAuditService;
import com.casahost.backend.common.exception.CustomException;
import com.casahost.backend.guestaccess.dto.AccessCredentialPinSecretResponse;
import com.casahost.backend.guestaccess.dto.AccessCredentialQrSecretResponse;
import com.casahost.backend.guestaccess.dto.AccessCredentialResponse;
import com.casahost.backend.guestaccess.entity.AccessCredential;
import com.casahost.backend.guestaccess.entity.AccessCredentialStatus;
import com.casahost.backend.guestaccess.entity.AccessCredentialType;
import com.casahost.backend.guestaccess.entity.AccessPass;
import com.casahost.backend.guestaccess.entity.AccessPassStatus;
import com.casahost.backend.guestaccess.entity.Guest;
import com.casahost.backend.guestaccess.entity.GuestStatus;
import com.casahost.backend.guestaccess.repository.AccessCredentialRepository;
import com.casahost.backend.guestaccess.repository.AccessPassRepository;
import com.casahost.backend.guestaccess.repository.GuestRepository;
import com.casahost.backend.properties.entity.Property;
import com.casahost.backend.users.entity.User;
import com.casahost.backend.users.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;

/**
 * Owner-facing credential lifecycle operations. Every operation is property
 * scoped and management locks always follow AccessPass then AccessCredential.
 * This service never resolves presented credentials and never calls G2.
 */
@Service
@RequiredArgsConstructor
public class OwnerAccessCredentialService {

    private static final int MAX_PAGE_SIZE = 100;
    private static final String OWNER_REVOKED_REASON = "OWNER_REVOKED";
    private static final String ROTATED_REASON = "ROTATED";

    private final AccessPassRepository accessPassRepository;
    private final AccessCredentialRepository accessCredentialRepository;
    private final GuestRepository guestRepository;
    private final GuestAccessOwnerAuthorizationService authorizationService;
    private final AccessPassStatusResolver statusResolver;
    private final AccessCredentialSecretGenerator secretGenerator;
    private final AccessCredentialCryptoService cryptoService;
    private final SecurityAuditService securityAuditService;
    private final UserRepository userRepository;
    @Qualifier("scheduleClock")
    private final Clock clock;

    @Transactional
    public AccessCredentialPinSecretResponse createPin(Long userId, Long propertyId, Long passId,
                                                       String correlationId) {
        Property property = authorizationService.requireManagerProperty(userId, propertyId);
        try {
            return createPinInTransaction(userId, property, passId, correlationId);
        } catch (DataIntegrityViolationException ex) {
            throw activeConflict();
        }
    }

    @Transactional
    public AccessCredentialQrSecretResponse createQr(Long userId, Long propertyId, Long passId,
                                                     String correlationId) {
        Property property = authorizationService.requireManagerProperty(userId, propertyId);
        try {
            return createQrInTransaction(userId, property, passId, correlationId);
        } catch (DataIntegrityViolationException ex) {
            throw activeConflict();
        }
    }

    @Transactional(readOnly = true)
    public Page<AccessCredentialResponse> list(Long userId, Long propertyId, Long passId,
                                               int page, int limit) {
        authorizationService.requireManagerProperty(userId, propertyId);
        requirePass(propertyId, passId);
        int safePage = Math.max(0, page);
        int safeLimit = Math.min(Math.max(1, limit), MAX_PAGE_SIZE);
        Pageable pageable = PageRequest.of(safePage, safeLimit,
                Sort.by(Sort.Direction.DESC, "createdAt")
                        .and(Sort.by(Sort.Direction.DESC, "id")));
        return accessCredentialRepository.findByPropertyIdAndAccessPassIdPaged(propertyId, passId, pageable)
                .map(AccessCredentialResponse::from);
    }

    @Transactional
    public AccessCredentialResponse revoke(Long userId, Long propertyId, Long passId, Long credentialId,
                                           String reason, String correlationId) {
        Property property = authorizationService.requireManagerProperty(userId, propertyId);
        AccessPass pass = lockPass(propertyId, passId);
        AccessCredential credential = accessCredentialRepository
                .findByPropertyIdAndAccessPassIdAndIdForUpdate(propertyId, pass.getId(), credentialId)
                .orElseThrow(() -> notFound("Access credential not found", "ACCESS_CREDENTIAL_NOT_FOUND"));

        if (credential.getStatus() == AccessCredentialStatus.ACTIVE) {
            credential.revoke(clock.instant(), userId, normalizeReason(reason, OWNER_REVOKED_REASON));
            accessCredentialRepository.saveAndFlush(credential);
            audit("ACCESS_CREDENTIAL_REVOKED", userId, property, correlationId,
                    "propertyId=" + propertyId + ",accessPassId=" + passId + ",credentialId=" + credentialId);
        }
        return AccessCredentialResponse.from(credential);
    }

    @Transactional
    public Object rotate(Long userId, Long propertyId, Long passId, Long credentialId,
                         String correlationId) {
        Property property = authorizationService.requireManagerProperty(userId, propertyId);
        AccessPass pass = lockPass(propertyId, passId);
        Guest guest = requireEligible(pass, propertyId);
        requireCredentialEligible(pass, clock.instant());
        AccessCredential oldCredential = accessCredentialRepository
                .findByPropertyIdAndAccessPassIdAndIdForUpdate(propertyId, pass.getId(), credentialId)
                .orElseThrow(() -> notFound("Access credential not found", "ACCESS_CREDENTIAL_NOT_FOUND"));
        if (oldCredential.getStatus() != AccessCredentialStatus.ACTIVE) {
            throw new CustomException("Only the active credential can be rotated", HttpStatus.CONFLICT,
                    "ACCESS_CREDENTIAL_NOT_ACTIVE");
        }

        Instant now = clock.instant();
        if (oldCredential.getType() == AccessCredentialType.PIN) {
            String pin = secretGenerator.generatePin();
            String publicIdentifier = secretGenerator.generatePublicIdentifier();
            String pinHash = cryptoService.hashPin(pin);
            oldCredential.revoke(now, userId, ROTATED_REASON);
            accessCredentialRepository.save(oldCredential);
            // Release the old (pass,type,activeSlot=1) key before inserting the replacement.
            accessCredentialRepository.flush();
            AccessCredential replacement = AccessCredential.activePin(
                    propertyId, pass.getId(), publicIdentifier, pinHash, userId);
            AccessCredential saved = accessCredentialRepository.saveAndFlush(replacement);
            audit("ACCESS_CREDENTIAL_ROTATED", userId, property, correlationId,
                    "propertyId=" + propertyId + ",accessPassId=" + passId
                            + ",oldCredentialId=" + oldCredential.getId() + ",credentialId=" + saved.getId());
            return pinResponse(saved, pin);
        }

        String rawToken = secretGenerator.generateQrToken();
        String publicIdentifier = secretGenerator.generatePublicIdentifier();
        String digest = cryptoService.qrTokenDigest(rawToken);
        oldCredential.revoke(now, userId, ROTATED_REASON);
        accessCredentialRepository.save(oldCredential);
        accessCredentialRepository.flush();
        AccessCredential replacement = AccessCredential.activeQr(
                propertyId, pass.getId(), publicIdentifier, digest, userId);
        AccessCredential saved = accessCredentialRepository.saveAndFlush(replacement);
        audit("ACCESS_CREDENTIAL_ROTATED", userId, property, correlationId,
                "propertyId=" + propertyId + ",accessPassId=" + passId
                        + ",oldCredentialId=" + oldCredential.getId() + ",credentialId=" + saved.getId());
        return qrResponse(saved, rawToken);
    }

    private AccessCredentialPinSecretResponse createPinInTransaction(Long userId, Property property,
                                                                       Long passId, String correlationId) {
        AccessPass pass = lockPass(property.getId(), passId);
        requireEligible(pass, property.getId());
        requireCredentialEligible(pass, clock.instant());
        ensureNoActive(pass, AccessCredentialType.PIN);
        String pin = secretGenerator.generatePin();
        AccessCredential credential = AccessCredential.activePin(
                property.getId(), pass.getId(), secretGenerator.generatePublicIdentifier(),
                cryptoService.hashPin(pin), userId);
        AccessCredential saved = accessCredentialRepository.saveAndFlush(credential);
        audit("ACCESS_CREDENTIAL_CREATED", userId, property, correlationId,
                "propertyId=" + property.getId() + ",accessPassId=" + pass.getId()
                        + ",credentialId=" + saved.getId() + ",type=PIN");
        return pinResponse(saved, pin);
    }

    private AccessCredentialQrSecretResponse createQrInTransaction(Long userId, Property property,
                                                                     Long passId, String correlationId) {
        AccessPass pass = lockPass(property.getId(), passId);
        requireEligible(pass, property.getId());
        requireCredentialEligible(pass, clock.instant());
        ensureNoActive(pass, AccessCredentialType.QR);
        String rawToken = secretGenerator.generateQrToken();
        AccessCredential credential = AccessCredential.activeQr(
                property.getId(), pass.getId(), secretGenerator.generatePublicIdentifier(),
                cryptoService.qrTokenDigest(rawToken), userId);
        AccessCredential saved = accessCredentialRepository.saveAndFlush(credential);
        audit("ACCESS_CREDENTIAL_CREATED", userId, property, correlationId,
                "propertyId=" + property.getId() + ",accessPassId=" + pass.getId()
                        + ",credentialId=" + saved.getId() + ",type=QR");
        return qrResponse(saved, rawToken);
    }

    private AccessPass lockPass(Long propertyId, Long passId) {
        return accessPassRepository.findByIdAndPropertyIdForUpdate(passId, propertyId)
                .orElseThrow(() -> notFound("Access pass not found", "ACCESS_PASS_NOT_FOUND"));
    }

    private AccessPass requirePass(Long propertyId, Long passId) {
        return accessPassRepository.findByIdAndPropertyId(passId, propertyId)
                .orElseThrow(() -> notFound("Access pass not found", "ACCESS_PASS_NOT_FOUND"));
    }

    private Guest requireEligible(AccessPass pass, Long propertyId) {
        Guest guest = guestRepository.findByIdAndPropertyId(pass.getGuestId(), propertyId)
                .orElseThrow(() -> new CustomException("Guest not found", HttpStatus.UNPROCESSABLE_ENTITY,
                        "GUEST_NOT_FOUND"));
        if (guest.getStatus() != GuestStatus.ACTIVE) {
            throw new CustomException("Credentials cannot be managed for an archived guest",
                    HttpStatus.UNPROCESSABLE_ENTITY, "GUEST_ARCHIVED");
        }
        return guest;
    }

    private void requireCredentialEligible(AccessPass pass, Instant now) {
        AccessPassStatus status = statusResolver.resolve(pass, now);
        switch (status) {
            case ACTIVE, SCHEDULED -> { }
            case EXPIRED -> throw new CustomException("Credentials cannot be managed for an expired pass",
                    HttpStatus.UNPROCESSABLE_ENTITY, "PASS_EXPIRED");
            case REVOKED -> throw new CustomException("Credentials cannot be managed for a revoked pass",
                    HttpStatus.UNPROCESSABLE_ENTITY, "PASS_REVOKED");
            case EXHAUSTED -> throw new CustomException("Credentials cannot be managed for an exhausted pass",
                    HttpStatus.UNPROCESSABLE_ENTITY, "PASS_EXHAUSTED");
        }
    }

    private void ensureNoActive(AccessPass pass, AccessCredentialType type) {
        if (accessCredentialRepository.findActiveByPropertyIdAndAccessPassIdAndTypeForUpdate(
                pass.getPropertyId(), pass.getId(), type).isPresent()) {
            throw activeConflict();
        }
    }

    private CustomException activeConflict() {
        return new CustomException("An active credential of this type already exists for the access pass",
                HttpStatus.CONFLICT, "ACTIVE_CREDENTIAL_ALREADY_EXISTS");
    }

    private CustomException notFound(String message, String code) {
        return new CustomException(message, HttpStatus.NOT_FOUND, code);
    }

    private String normalizeReason(String reason, String fallback) {
        if (reason == null || reason.trim().isEmpty()) return fallback;
        String value = reason.trim();
        if (value.length() > 500) {
            throw new CustomException("Revocation reason must be at most 500 characters",
                    HttpStatus.UNPROCESSABLE_ENTITY, "INVALID_ACCESS_CREDENTIAL_REVOCATION_REASON");
        }
        return value;
    }

    private AccessCredentialPinSecretResponse pinResponse(AccessCredential credential, String pin) {
        return AccessCredentialPinSecretResponse.builder()
                .id(credential.getId()).propertyId(credential.getPropertyId()).accessPassId(credential.getAccessPassId())
                .type(credential.getType()).status(credential.getStatus()).publicIdentifier(credential.getPublicIdentifier())
                .createdAt(credential.getCreatedAt()).oneTimePin(pin).build();
    }

    private AccessCredentialQrSecretResponse qrResponse(AccessCredential credential, String rawToken) {
        return AccessCredentialQrSecretResponse.builder()
                .id(credential.getId()).propertyId(credential.getPropertyId()).accessPassId(credential.getAccessPassId())
                .type(credential.getType()).status(credential.getStatus()).publicIdentifier(credential.getPublicIdentifier())
                .createdAt(credential.getCreatedAt())
                .qrPresentation("casahost://access/v1/" + rawToken).build();
    }

    private void audit(String type, Long userId, Property property, String correlationId, String details) {
        User user = userRepository.findById(userId).orElse(null);
        securityAuditService.recordEvent(type, userId, user == null ? null : user.getEmail(), property.getTenantId(),
                null, null, correlationId == null || correlationId.isBlank() ? "owner-credential" : correlationId,
                "SUCCESS", details);
    }
}
