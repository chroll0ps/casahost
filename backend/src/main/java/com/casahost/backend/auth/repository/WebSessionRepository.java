package com.casahost.backend.auth.repository;

import com.casahost.backend.auth.entity.SessionStatus;
import com.casahost.backend.auth.entity.WebSession;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import jakarta.persistence.LockModeType;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;

@Repository
public interface WebSessionRepository extends JpaRepository<WebSession, Long> {
    Optional<WebSession> findBySessionTokenHashAndStatus(String sessionTokenHash, SessionStatus status);
    List<WebSession> findByUserIdAndStatus(Long userId, SessionStatus status);
    List<WebSession> findByUserId(Long userId);
    Optional<WebSession> findByIdAndUserId(Long id, Long userId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from WebSession s where s.refreshTokenHash = :hash")
    Optional<WebSession> findByRefreshTokenHashForUpdate(@Param("hash") String hash);

    Optional<WebSession> findByPreviousRefreshTokenHash(String hash);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update WebSession s set s.status = com.casahost.backend.auth.entity.SessionStatus.REVOKED, s.revokedAt = :now "
            + "where s.userId = :userId and s.status = com.casahost.backend.auth.entity.SessionStatus.ACTIVE and s.id <> :currentId")
    int revokeOtherActiveSessions(@Param("userId") Long userId, @Param("currentId") Long currentId, @Param("now") java.time.LocalDateTime now);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update WebSession s set s.status = com.casahost.backend.auth.entity.SessionStatus.REVOKED, s.revokedAt = :now "
            + "where s.userId = :userId and s.trustedDeviceId = :deviceId and s.status = com.casahost.backend.auth.entity.SessionStatus.ACTIVE")
    int revokeActiveSessionsForTrustedDevice(@Param("userId") Long userId, @Param("deviceId") Long deviceId, @Param("now") java.time.LocalDateTime now);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Transactional
    @Query("update WebSession s set s.lastSeenAt = :now, s.lastSeenUpdateAt = :now "
            + "where s.id = :id and s.status = com.casahost.backend.auth.entity.SessionStatus.ACTIVE "
            + "and (s.lastSeenUpdateAt is null or s.lastSeenUpdateAt <= :cutoff)")
    int touchIfStale(@Param("id") Long id, @Param("now") java.time.LocalDateTime now, @Param("cutoff") java.time.LocalDateTime cutoff);
}
