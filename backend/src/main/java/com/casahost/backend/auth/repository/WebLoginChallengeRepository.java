package com.casahost.backend.auth.repository;

import com.casahost.backend.auth.entity.ChallengeStatus;
import com.casahost.backend.auth.entity.WebLoginChallenge;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.data.jpa.repository.Lock;
import jakarta.persistence.LockModeType;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Optional;

@Repository
public interface WebLoginChallengeRepository extends JpaRepository<WebLoginChallenge, Long> {
    Optional<WebLoginChallenge> findByChallengeId(String challengeId);
    Optional<WebLoginChallenge> findByChallengeIdAndStatus(String challengeId, ChallengeStatus status);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from WebLoginChallenge c where c.challengeId = :challengeId")
    Optional<WebLoginChallenge> findByChallengeIdForUpdate(@Param("challengeId") String challengeId);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update WebLoginChallenge c set c.status = :next, c.userId = :userId, c.trustedDeviceId = :deviceId " +
            "where c.challengeId = :challengeId and c.status = :expected and c.expiresAt > :now")
    int transitionToScanned(@Param("challengeId") String challengeId,
                            @Param("expected") ChallengeStatus expected,
                            @Param("next") ChallengeStatus next,
                            @Param("userId") Long userId,
                            @Param("deviceId") Long deviceId,
                            @Param("now") LocalDateTime now);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update WebLoginChallenge c set c.status = :next, c.approvedAt = :approvedAt, c.trustedDeviceId = :deviceId " +
            "where c.challengeId = :challengeId and c.status = :expected and c.expiresAt > :now")
    int transitionToApproved(@Param("challengeId") String challengeId,
                             @Param("expected") ChallengeStatus expected,
                             @Param("next") ChallengeStatus next,
                             @Param("deviceId") Long deviceId,
                             @Param("approvedAt") LocalDateTime approvedAt,
                             @Param("now") LocalDateTime now);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update WebLoginChallenge c set c.status = :next, c.consumedAt = :consumedAt " +
            "where c.challengeId = :challengeId and c.status = :expected and c.expiresAt > :now")
    int transitionToRejected(@Param("challengeId") String challengeId,
                             @Param("expected") ChallengeStatus expected,
                             @Param("next") ChallengeStatus next,
                             @Param("consumedAt") LocalDateTime consumedAt,
                             @Param("now") LocalDateTime now);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update WebLoginChallenge c set c.status = :next, c.consumedAt = :consumedAt " +
            "where c.challengeId = :challengeId and c.status = :expected and c.expiresAt > :now")
    int transitionToConsumed(@Param("challengeId") String challengeId,
                             @Param("expected") ChallengeStatus expected,
                             @Param("next") ChallengeStatus next,
                             @Param("consumedAt") LocalDateTime consumedAt,
                             @Param("now") LocalDateTime now);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update WebLoginChallenge c set c.status = :expired where c.challengeId = :challengeId " +
            "and c.status in :activeStates and c.expiresAt <= :now")
    int expireIfNeeded(@Param("challengeId") String challengeId,
                       @Param("expired") ChallengeStatus expired,
                       @Param("activeStates") java.util.Collection<ChallengeStatus> activeStates,
                       @Param("now") LocalDateTime now);
}
