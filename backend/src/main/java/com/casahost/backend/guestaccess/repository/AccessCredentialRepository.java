package com.casahost.backend.guestaccess.repository;

import com.casahost.backend.guestaccess.entity.AccessCredential;
import com.casahost.backend.guestaccess.entity.AccessCredentialStatus;
import com.casahost.backend.guestaccess.entity.AccessCredentialType;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

/** Property-scoped credential queries. Bare-ID access is intentionally not added. */
@Repository
public interface AccessCredentialRepository extends JpaRepository<AccessCredential, Long> {

    Optional<AccessCredential> findByPropertyIdAndId(Long propertyId, Long id);

    List<AccessCredential> findByPropertyIdAndAccessPassId(Long propertyId, Long accessPassId);

    @Query("select credential from AccessCredential credential "
            + "where credential.propertyId = :propertyId and credential.accessPassId = :accessPassId")
    Page<AccessCredential> findByPropertyIdAndAccessPassIdPaged(@Param("propertyId") Long propertyId,
                                                                @Param("accessPassId") Long accessPassId,
                                                                Pageable pageable);

    Optional<AccessCredential> findByPropertyIdAndPublicIdentifier(Long propertyId, String publicIdentifier);

    Optional<AccessCredential> findByPropertyIdAndPublicIdentifierAndType(
            Long propertyId, String publicIdentifier, AccessCredentialType type);

    Optional<AccessCredential> findByPropertyIdAndQrTokenHashAndType(
            Long propertyId, String qrTokenHash, AccessCredentialType type);

    Optional<AccessCredential> findByPropertyIdAndAccessPassIdAndTypeAndStatus(
            Long propertyId, Long accessPassId, AccessCredentialType type, AccessCredentialStatus status);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select credential from AccessCredential credential "
            + "where credential.propertyId = :propertyId "
            + "and credential.accessPassId = :accessPassId "
            + "and credential.id = :id")
    Optional<AccessCredential> findByPropertyIdAndAccessPassIdAndIdForUpdate(
            @Param("propertyId") Long propertyId,
            @Param("accessPassId") Long accessPassId,
            @Param("id") Long id);

    /**
     * Future credential lifecycle code must lock the AccessPass before this
     * row, revoke/flush the old active credential, then insert its replacement.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select credential from AccessCredential credential "
            + "where credential.propertyId = :propertyId and credential.id = :id")
    Optional<AccessCredential> findByPropertyIdAndIdForUpdate(
            @Param("propertyId") Long propertyId, @Param("id") Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select credential from AccessCredential credential "
            + "where credential.propertyId = :propertyId "
            + "and credential.accessPassId = :accessPassId "
            + "and credential.type = :type "
            + "and credential.status = com.casahost.backend.guestaccess.entity.AccessCredentialStatus.ACTIVE")
    Optional<AccessCredential> findActiveByPropertyIdAndAccessPassIdAndTypeForUpdate(
            @Param("propertyId") Long propertyId,
            @Param("accessPassId") Long accessPassId,
            @Param("type") AccessCredentialType type);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select credential from AccessCredential credential "
            + "where credential.propertyId = :propertyId "
            + "and credential.publicIdentifier = :publicIdentifier "
            + "and credential.type = :type")
    Optional<AccessCredential> findByPropertyIdAndPublicIdentifierForUpdate(
            @Param("propertyId") Long propertyId,
            @Param("publicIdentifier") String publicIdentifier,
            @Param("type") AccessCredentialType type);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select credential from AccessCredential credential "
            + "where credential.propertyId = :propertyId "
            + "and credential.qrTokenHash = :qrTokenHash "
            + "and credential.type = :type")
    Optional<AccessCredential> findByPropertyIdAndQrTokenHashForUpdate(
            @Param("propertyId") Long propertyId,
            @Param("qrTokenHash") String qrTokenHash,
            @Param("type") AccessCredentialType type);
}
