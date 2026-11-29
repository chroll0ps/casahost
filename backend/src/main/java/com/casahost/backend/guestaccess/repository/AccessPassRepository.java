package com.casahost.backend.guestaccess.repository;

import com.casahost.backend.guestaccess.entity.AccessPass;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface AccessPassRepository extends JpaRepository<AccessPass, Long> {
    @EntityGraph(attributePaths = "accessPointIds")
    List<AccessPass> findByPropertyIdOrderByCreatedAtDesc(Long propertyId, Pageable pageable);
    @EntityGraph(attributePaths = "accessPointIds")
    Optional<AccessPass> findByIdAndPropertyId(Long id, Long propertyId);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select distinct pass from AccessPass pass left join fetch pass.accessPointIds "
            + "where pass.id = :id and pass.propertyId = :propertyId")
    Optional<AccessPass> findByIdAndPropertyIdForUpdate(@Param("id") Long id, @Param("propertyId") Long propertyId);
    @EntityGraph(attributePaths = "accessPointIds")
    List<AccessPass> findByPropertyIdAndGuestId(Long propertyId, Long guestId);
}
