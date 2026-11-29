package com.casahost.backend.guestaccess.repository;

import com.casahost.backend.guestaccess.entity.AccessAttempt;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface AccessAttemptRepository extends JpaRepository<AccessAttempt, Long>,
        JpaSpecificationExecutor<AccessAttempt> {

    Optional<AccessAttempt> findByIdAndPropertyId(Long id, Long propertyId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select attempt from AccessAttempt attempt where attempt.propertyId = :propertyId "
            + "and attempt.accessRequestId = :accessRequestId")
    Optional<AccessAttempt> findByPropertyIdAndAccessRequestIdForUpdate(
            @Param("propertyId") Long propertyId,
            @Param("accessRequestId") String accessRequestId);
}
